import { expect, test } from "vitest";
import {
  assertReferenceLifecycleRest,
  referenceLifecycleConfig,
  admin,
  viewer,
} from "@lacecms/test-utils";
import * as platform from "./index.js";
import { openNodeTestRuntime } from "./test-support/node-runtime-harness.js";

test("Node REST exposes reference targets, verified cycle evidence and reviewed removal", async () => {
  let actor = admin;
  const runtime = await openNodeTestRuntime(platform, {
    config: await referenceLifecycleConfig(),
    actors: { resolve: async () => actor },
    sync: true,
  });
  runtime.runtime.database.connection
    .prepare(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, '', ?, 1, 'admin', 0, 1, 1)",
    )
    .run(admin.id, "admin@lace.test");
  await assertReferenceLifecycleRest(
    {
      request: runtime.request,
      raceRequest: runtime.request,
      asViewer: async (run) => {
        actor = viewer;
        try {
          await run();
        } finally {
          actor = admin;
        }
      },
    },
    expect,
  );
});
