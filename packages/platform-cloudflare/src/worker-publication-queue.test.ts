import { afterEach, expect, test, vi } from "vitest";
import { createCloudflareWorker } from "./index.js";
import { object, string } from "./test-support/json.js";
import { createWorkerFixture } from "./test-support/worker-harness.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
const path = "/api/v1/admin/collections/notes/publication-groups";

function delivery(body: unknown, attempts = 1) {
  return { body, attempts, ack: vi.fn(), retry: vi.fn() };
}

async function setup() {
  const send = vi.fn(async (_body: unknown, _options?: { delaySeconds: number }) => {});
  const info = vi.fn<(record: Record<string, string>) => void>();
  const fixture = await createWorkerFixture(createCloudflareWorker, cleanups, {
    env: { PUBLICATION_QUEUE: { send } },
    operationalLogger: { info, error() {} },
  });
  await fixture.signIn();
  const created = await fixture.call("/api/v1/admin/models/notes/entries", {
    method: "POST",
    json: { slug: "queue-test", title: "Queue test", blocks: [], fields: {} },
  });
  expect(created.response.status).toBe(201);
  const submit = async () => {
    const result = await fixture.call(path, {
      method: "POST",
      headers: { "idempotency-key": "review" },
      json: { selection: [{ entryId: string(object(created.body).id), revision: 1 }] },
    });
    expect(result.response.status).toBe(202);
    return string(object(result.body).groupId);
  };
  const consume = async (body: unknown, attempts = 1, env = fixture.env) => {
    const msg = delivery(body, attempts);
    await fixture.worker.queue({ messages: [msg] }, env, fixture.ctx);
    return msg;
  };
  return { ...fixture, send, submit, consume, info };
}

test("indexed recovery survives a lost send, an interrupted row and exhausted transport retries", async () => {
  const f = await setup();
  f.send.mockRejectedValueOnce(new Error("producer unavailable"));
  const groupId = await f.submit();
  const body = { version: 1, groupId };
  await f.submit();
  expect(f.send).toHaveBeenCalledTimes(1);
  const cron = () => f.worker.scheduled({}, f.env, f.ctx);
  f.advance(61_000);
  await Promise.all([cron(), cron()]);
  expect(f.send).toHaveBeenCalledTimes(2);
  expect(f.send.mock.lastCall?.[0]).toEqual(body);
  const groups = f.runtime.repository.publicationGroups;
  vi.spyOn(groups, "release").mockRejectedValueOnce(new Error("consumer interrupted after commit"));
  // The provider discards the final attempted delivery. No continuation was handed off.
  const interrupted = await f.consume(body, 4);
  expect(interrupted.retry).toHaveBeenCalledWith({ delaySeconds: 16 });
  expect(interrupted.ack).not.toHaveBeenCalled();
  const page = async () => object((await f.call(path + "/" + groupId)).body);
  expect(await page()).toMatchObject({ counts: { published: 1 }, closedAt: null, receipt: null });
  const stale = await f.consume(body);
  expect(stale.ack).toHaveBeenCalledOnce();
  expect(f.send).toHaveBeenCalledTimes(2);
  f.advance(121_000);
  await cron();
  expect(f.send).toHaveBeenCalledTimes(3);
  const [first, duplicate] = await Promise.all([f.consume(body), f.consume(body)]);
  expect(first.ack).toHaveBeenCalledOnce();
  expect(duplicate.ack).toHaveBeenCalledOnce();
  const closed = await page();
  expect(closed).toMatchObject({
    counts: { pending: 0, published: 1 },
    receipt: { eventId: expect.any(String) },
  });
  const receipt = object(closed.receipt);
  expect(f.info.mock.calls).toEqual([
    [
      {
        component: "publication-group",
        groupId,
        outcome: "closed",
        published: "1",
        current: "0",
        failed: "0",
        retries: "0",
        eventId: receipt.eventId,
        targetVersion: String(receipt.targetVersion),
      },
    ],
  ]);
  await f.consume(body);
  await cron();
  expect(await page()).toEqual(closed);
  expect(f.send).toHaveBeenCalledTimes(3);
});

test("backup admission covers queue work and cron, resuming the same confirmed selection", async () => {
  const f = await setup();
  const groupId = await f.submit();
  const body = { version: 1, groupId };
  let paused = true;
  const permits: string[] = [];
  const env = {
    ...f.env,
    LACE_BACKUP_ENABLED: "true",
    CF_VERSION_METADATA: { id: "fixture" },
    LACE_BACKUP_RUNNER_SECRET: "a".repeat(43),
    BACKUP_COORDINATOR: {
      idFromName: () => "one",
      get: () => ({
        async fetch(request: Request) {
          const { kind } = object(await request.json());
          permits.push(string(kind));
          return Response.json(kind === "admit" ? !paused : true);
        },
      }),
    },
  };
  await expect(f.consume(body, 1, env)).rejects.toThrow("Backup in progress");
  f.advance(61_000);
  await f.worker.scheduled({}, env, f.ctx);
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(permits).toEqual(["admit", "admit"]);
  expect((await f.call(path + "/" + groupId)).body).toMatchObject({
    counts: { pending: 1 },
    receipt: null,
  });
  paused = false;
  const pausedAdmission = { ...env, LACE_PUBLICATION_ADMISSION: "paused" };
  expect(f.worker.runtime(pausedAdmission).publication.access.admit).toBeUndefined();
  f.send.mockRejectedValueOnce(new Error("continuation unavailable"));
  const failed = await f.consume(body, 1, pausedAdmission);
  expect(failed.retry).toHaveBeenCalledWith({ delaySeconds: 2 });
  expect(failed.ack).not.toHaveBeenCalled();
  expect((await f.consume(body, 2, pausedAdmission)).ack).toHaveBeenCalledOnce();
  expect(permits).toEqual(["admit", "admit", "admit", "release", "admit", "release"]);
  expect((await f.call(path + "/" + groupId)).body).toMatchObject({
    counts: { published: 1 },
    receipt: { eventId: expect.any(String) },
  });
});

test("storage failures use the SQL retry clock independently of transport attempts", async () => {
  const f = await setup();
  const groupId = await f.submit();
  const body = { version: 1, groupId };
  vi.spyOn(f.runtime.repository.publicationGroups, "publish").mockRejectedValue(
    new Error("D1_ERROR: overloaded"),
  );
  for (const seconds of [1, 2, 0]) {
    const msg = await f.consume(body);
    expect(f.send.mock.lastCall).toEqual([body, { delaySeconds: seconds }]);
    expect(msg.ack).toHaveBeenCalledOnce();
    f.advance(seconds * 1000 + 1);
  }
  await f.consume(body);
  expect((await f.call(path + "/" + groupId)).body).toMatchObject({
    counts: { failed: 1, published: 0 },
    items: [{ reason: "STORAGE_RETRY_EXHAUSTED" }],
    receipt: null,
  });
  expect(f.info.mock.calls).toEqual([
    [
      {
        component: "publication-group",
        groupId,
        outcome: "closed",
        published: "0",
        current: "0",
        failed: "1",
        retries: "3",
      },
    ],
  ]);
});
