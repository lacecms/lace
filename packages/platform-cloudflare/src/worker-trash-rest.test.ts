import { assertEntryTrashRest, trashRestConfig } from "@lacecms/test-utils";
import { expect, onTestFinished, test } from "vitest";
import { createCloudflareWorker } from "./index.js";
import { D1_QUERY_BUDGET } from "./d1/database.js";
import { countingD1 } from "./test-support/d1-test-harness.js";
import { createWorkerFixture, origin } from "./test-support/worker-harness.js";

test("Worker on local D1 serves the session-only single-entry Trash contract", async () => {
  const cleanups: Array<() => unknown> = [];
  onTestFinished(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  const fixture = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: await trashRestConfig(),
  });
  await fixture.signIn();
  const { binding, stats } = countingD1(fixture.local.database);
  const env = { ...fixture.env, DB: binding };
  await assertEntryTrashRest(
    {
      request: async (path, init) => {
        stats.queries = 0;
        const headers = new Headers({
          cookie: fixture.cookie!,
          origin,
          "cf-connecting-ip": "203.0.113.199",
        });
        new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
        const response = await fixture.worker.fetch(
          new Request(origin + path, { ...init, headers }),
          env,
          fixture.ctx,
        );
        await fixture.settle();
        expect(stats.queries, path).toBeLessThanOrEqual(D1_QUERY_BUDGET);
        return response;
      },
      setRole: async (role) => {
        await fixture.local.database
          .prepare("update user set role = ? where email = 'admin@lace.test'")
          .bind(role)
          .run();
      },
    },
    expect,
  );
});
