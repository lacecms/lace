import { unixMilliseconds } from "@lacecms/domain";
import {
  assertTrashGroupsRest,
  createUserByInvitation,
  trashGroupRestConfig,
} from "@lacecms/test-utils";
import { expect, onTestFinished, test } from "vitest";
import { createCloudflareWorker, TRASH_MAINTENANCE_CRON } from "./index.js";
import { measureInvocation } from "./test-support/invocation-budget.js";
import { countingD1 } from "./test-support/d1-test-harness.js";
import { createWorkerFixture, origin, password } from "./test-support/worker-harness.js";

test("Worker on local D1 admits and recovers Trash groups through browser sessions", async () => {
  const cleanups: Array<() => unknown> = [];
  onTestFinished(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  const deliveries: unknown[] = [];
  const fixture = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: await trashGroupRestConfig(),
    env: {
      PUBLICATION_QUEUE: {
        send: async (message: unknown) => {
          deliveries.push(message);
        },
      },
    },
  });
  await fixture.signIn();
  const db = fixture.local.database;
  const admin = await db
    .prepare("select id from user where email='admin@lace.test'")
    .first<{ id: string }>();
  const email = "trash-editor@lace.test";
  await createUserByInvitation(fixture.runtime.security, {
    email,
    invitedBy: admin!.id,
    now: fixture.now(),
    password,
    role: "editor",
  });
  const session = await fixture.worker.fetch(
    new Request(`${origin}/api/auth/sign-in/email`, {
      body: JSON.stringify({ email, password }),
      headers: { "content-type": "application/json", origin, "cf-connecting-ip": "203.0.113.212" },
      method: "POST",
    }),
    fixture.env,
    fixture.ctx,
  );
  expect(session.status).toBe(200);
  const editorCookie = session.headers.getSetCookie()[0]!.split(";")[0]!;
  const { binding, stats } = countingD1(db);
  const env = { ...fixture.env, DB: binding };
  const request = (cookie: string) => async (path: string, init?: RequestInit) => {
    return measureInvocation(
      `Trash ${init?.method ?? "GET"} ${path.split("?")[0]}`,
      stats,
      async () => {
        const headers = new Headers({ cookie, origin, "cf-connecting-ip": "203.0.113.212" });
        new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
        const response = await fixture.worker.fetch(
          new Request(origin + path, { ...init, headers }),
          env,
          fixture.ctx,
        );
        await fixture.settle();
        return response;
      },
    );
  };
  await assertTrashGroupsRest(
    {
      request: request(fixture.cookie!),
      editorRequest: request(editorCookie),
      advanceTime: fixture.advance,
      abandonLease: async (id) => {
        const consumer = fixture.runtime.repository.trashGroups.worker;
        expect(await consumer.claimTrashGroup(id, unixMilliseconds(fixture.now()))).not.toBeNull();
      },
      runWorker: () =>
        measureInvocation("Trash scheduled progress", stats, async () => {
          await fixture.worker.scheduled({ cron: TRASH_MAINTENANCE_CRON }, env, fixture.ctx);
          await fixture.settle();
        }),
    },
    expect,
  );
  expect(deliveries).toEqual(
    Array.from({ length: 4 }, () => ({
      version: 1,
      type: "trash-group",
      groupId: expect.any(String),
    })),
  );
});

test("a full 100-entry move review and admission fit authenticated D1 invocations", async () => {
  const cleanups: Array<() => unknown> = [];
  onTestFinished(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  const f = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: await trashGroupRestConfig(),
  });
  await f.signIn();
  const selection = [];
  for (let index = 0; index < 100; index++) {
    const { response, body } = await f.call("/api/v1/admin/models/notes/entries", {
      method: "POST",
      headers: { origin },
      json: { title: "Record " + index, slug: "record-" + index, fields: {}, blocks: [] },
    });
    expect(response.status).toBe(201);
    selection.push({ entryId: (body as { id: string }).id, expectedRevision: 1 });
  }
  await f.settle();
  const { binding, stats } = countingD1(f.local.database);
  const env = { ...f.env, DB: binding };
  const submit = (resource: string, payload: unknown, status: number) =>
    measureInvocation("Trash 100 " + resource, stats, async () => {
      const body = JSON.stringify(payload);
      const response = await f.worker.fetch(
        new Request(origin + "/api/v1/admin/trash/" + resource, {
          method: "POST",
          headers: {
            origin,
            cookie: f.cookie!,
            "content-type": "application/json",
            "cf-connecting-ip": "203.0.113.212",
            "idempotency-key": "full-selection",
          },
          body,
        }),
        env,
        f.ctx,
      );
      const text = await response.text();
      await f.settle();
      expect(response.status).toBe(status);
      console.info("Trash 100", resource, {
        requestBytes: Buffer.byteLength(body),
        responseBytes: Buffer.byteLength(text),
      });
      return JSON.parse(text);
    });
  const review = await submit("reviews", { action: "move", modelKey: "notes", selection }, 200);
  expect(review.rows).toHaveLength(100);
  expect(await submit("groups", { reviewId: review.reviewId, confirmed: true }, 202)).toMatchObject(
    { groupId: expect.any(String) },
  );
});
