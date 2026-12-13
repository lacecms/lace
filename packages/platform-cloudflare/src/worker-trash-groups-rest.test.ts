import {
  assertTrashGroupsRest,
  createUserByInvitation,
  trashGroupRestConfig,
} from "@lacecms/test-utils";
import { expect, onTestFinished, test } from "vitest";
import { createCloudflareWorker, TRASH_MAINTENANCE_CRON } from "./index.js";
import { D1_QUERY_BUDGET } from "./d1/database.js";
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
    stats.queries = 0;
    const headers = new Headers({ cookie, origin, "cf-connecting-ip": "203.0.113.212" });
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    const response = await fixture.worker.fetch(
      new Request(origin + path, { ...init, headers }),
      env,
      fixture.ctx,
    );
    await fixture.settle();
    expect(stats.queries, path).toBeLessThanOrEqual(D1_QUERY_BUDGET);
    return response;
  };
  await assertTrashGroupsRest(
    {
      request: request(fixture.cookie!),
      editorRequest: request(editorCookie),
      advanceTime: fixture.advance,
      runWorker: () =>
        fixture.worker.scheduled({ cron: TRASH_MAINTENANCE_CRON }, fixture.env, fixture.ctx),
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
