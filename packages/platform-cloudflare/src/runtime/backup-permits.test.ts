import { expect, test, vi } from "vitest";
import { WorkerBackupBinding } from "./backup-binding.js";
import { trackBackupBindings, withBackupRequest, withBackupSchedule } from "./backup-permits.js";
import type { R2Bucket } from "../media/r2-storage.js";

function fixture(admitted = true) {
  const events: string[] = [];
  const namespace = {
    idFromName: (name: string) => name,
    get: () => ({
      async fetch(request: Request) {
        const { kind } = (await request.json()) as { kind: string };
        events.push(kind);
        return Response.json(kind === "admit" ? admitted : true);
      },
    }),
  };
  const work: Promise<unknown>[] = [];
  return {
    coordinator: new WorkerBackupBinding(namespace, "https://cms.test", "a".repeat(43), "version"),
    events,
    work,
    defer: (task: Promise<unknown>) => {
      work.push(task);
    },
  };
}

test("a permit survives the HTTP response and outstanding background writes", async () => {
  const { coordinator, events, work, defer } = fixture();
  const pending = Promise.withResolvers<void>();
  const response = await withBackupRequest(coordinator, defer, async (waitUntil) => {
    waitUntil(pending.promise);
    return new Response("streamed");
  });
  expect(events).toEqual(["admit"]);
  expect(await response.text()).toBe("streamed");
  expect(events).toEqual(["admit"]);
  pending.resolve();
  await Promise.all(work);
  expect(events).toEqual(["admit", "release"]);
});

test("blocked scheduled work never starts and failed provider mutations retain their permits", async () => {
  const blocked = fixture(false);
  const schedule = vi.fn(async () => {});
  await withBackupSchedule(blocked.coordinator, schedule);
  expect(schedule).not.toHaveBeenCalled();

  const { coordinator, events, work, defer } = fixture();
  const env = trackBackupBindings({
    MEDIA: {
      put: async () => {
        throw new Error("delivery uncertain");
      },
    },
  });
  const response = await withBackupRequest(coordinator, defer, async () => {
    await (env.MEDIA as R2Bucket).put("key", new Uint8Array([1])).catch(() => undefined);
    return new Response(null);
  });
  expect(response.status).toBe(200);
  await Promise.all(work);
  expect(events).toEqual(["admit"]);
});

test("cancelling a pending stream retains its permit without blocking another request", async () => {
  const { coordinator, events, work, defer } = fixture();
  const pending = new ReadableStream<Uint8Array>({});
  const [streaming, completed] = await Promise.all([
    withBackupRequest(coordinator, defer, async () => new Response(pending)),
    withBackupRequest(coordinator, defer, async () => new Response(null, { status: 204 })),
  ]);
  expect(completed.status).toBe(204);
  await streaming.body?.cancel();
  await Promise.all(work);
  expect(events).toEqual(["admit", "admit", "release"]);
});
