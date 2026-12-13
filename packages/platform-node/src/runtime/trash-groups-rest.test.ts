import { unixMilliseconds } from "@lacecms/domain";
import {
  assertTrashGroupsRest,
  createUserByInvitation,
  trashGroupRestConfig,
} from "@lacecms/test-utils";
import { expect, test } from "vitest";
import * as platform from "../index.js";
import { openNodeTestRuntime } from "../test-support/node-runtime-harness.js";

test("Node SQLite admits and recovers Trash groups through browser sessions", async () => {
  let now = Date.now();
  const config = await trashGroupRestConfig();
  const harness = await openNodeTestRuntime(platform, {
    actor: null,
    clock: { now: () => unixMilliseconds(now) },
    config,
    sync: true,
  });
  const security = harness.runtime.security;
  const email = "trash-admin@lace.test";
  const editorEmail = "trash-editor@lace.test";
  const password = "trash-test-password";
  const setup = await security.createSetupToken();
  const { user } = await security.bootstrap({ email, password, token: setup.token });
  await createUserByInvitation(security, {
    email: editorEmail,
    invitedBy: user.id,
    now,
    password,
    role: "editor",
  });

  const origin = "https://lace.test";
  async function signedIn(email: string) {
    const session = await harness.request("/api/auth/sign-in/email", {
      body: JSON.stringify({ email, password }),
      method: "POST",
    });
    expect(session.status).toBe(200);
    const cookie = session.headers.getSetCookie()[0]!.split(";")[0]!;
    return async (path: string, init?: RequestInit) => {
      const headers = new Headers({ cookie, origin });
      new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
      return harness.runtime.app.fetch(new Request(origin + path, { ...init, headers }));
    };
  }
  await assertTrashGroupsRest(
    {
      request: await signedIn(email),
      editorRequest: await signedIn(editorEmail),
      advanceTime: (milliseconds) => {
        now += milliseconds;
      },
      abandonLease: async (id) => {
        const worker = harness.runtime.repository.trashGroups.worker;
        expect(await worker.claimTrashGroup(id, unixMilliseconds(now))).not.toBeNull();
        harness.reopen(config);
      },
      runWorker: () => harness.runtime.advanceTrashGroups(),
    },
    expect,
  );
});
