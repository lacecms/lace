import { assertEntryTrashRest, InMemoryObjectStorage, trashRestConfig } from "@lacecms/test-utils";
import { expect, test } from "vitest";
import * as platform from "../index.js";
import { openNodeTestRuntime } from "../test-support/node-runtime-harness.js";

test("Node SQLite serves the session-only single-entry Trash contract", async () => {
  const harness = await openNodeTestRuntime(platform, {
    actor: null,
    config: await trashRestConfig(),
    storage: new InMemoryObjectStorage(),
    sync: true,
  });
  const security = harness.runtime.security;
  const email = "trash-admin@lace.test";
  const password = "trash-test-password";
  const setup = await security.createSetupToken();
  await security.bootstrap({ email, password, token: setup.token });
  const session = await harness.request("/api/auth/sign-in/email", {
    body: JSON.stringify({ email, password }),
    method: "POST",
  });
  expect(session.status).toBe(200);
  const cookie = session.headers.getSetCookie()[0]!.split(";")[0]!;
  const origin = "https://lace.test";
  await assertEntryTrashRest(
    {
      request: async (path, init) => {
        const headers = new Headers({ cookie, origin });
        new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
        return harness.runtime.app.fetch(new Request(origin + path, { ...init, headers }));
      },
      setRole: async (role) => {
        harness.runtime.database.connection
          .prepare("update user set role = ? where email = ?")
          .run(role, email);
      },
    },
    expect,
  );
});
