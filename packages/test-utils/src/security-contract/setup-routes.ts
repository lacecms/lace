import {
  bootstrapped,
  createUserByInvitation,
  hour,
  password,
  SECURITY_CONTRACT_EPOCH,
  SECURITY_CONTRACT_ORIGIN,
  type SecurityContractCase,
  type SecurityContractHarness,
} from "./harness.js";

type FetchRoute = Awaited<ReturnType<SecurityContractHarness["openRoutes"]>>;

const setupPath = "/api/v1/setup/admin";
const statePath = "/api/v1/setup/state";
const signInPath = "/api/auth/sign-in/email";
const adminEmail = "admin@lace.test";
const otherPassword = "another valid password";

function request(path: string, input?: unknown): Request {
  return new Request(
    new URL(path, SECURITY_CONTRACT_ORIGIN),
    input === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "content-type": "application/json", origin: SECURITY_CONTRACT_ORIGIN },
          body: JSON.stringify(input),
        },
  );
}

async function reachedGate(gate: { readonly reached: Promise<void> }, response: Promise<Response>) {
  await Promise.race([
    gate.reached,
    response.then((value) => {
      throw new Error(`Setup returned ${value.status} before reaching the password gate.`);
    }),
  ]);
}

const overlaps: readonly SecurityContractCase[] = [
  { sameToken: false, sameEmail: false },
  { sameToken: true, sameEmail: false },
  { sameToken: false, sameEmail: true },
  { sameToken: true, sameEmail: true },
].map(({ sameEmail, sameToken }) => ({
  name: `overlapping setup routes with ${sameToken ? "one token" : "two tokens"} and ${sameEmail ? "one normalized email" : "two emails"} have one winner`,
  async run(runtime, expect) {
    const harness = await runtime.open();
    const first = await harness.openRoutes();
    const second = await harness.openRoutes();
    const { token } = await harness.security.createSetupToken();
    const competingToken = sameToken ? token : (await harness.security.createSetupToken()).token;
    const inputs = [
      { email: adminEmail, password, token },
      {
        email: sameEmail ? "Admin@Lace.test" : "other@lace.test",
        password: otherPassword,
        token: competingToken,
      },
    ] as const;
    const start = harness.pauseBeforePasswordWrite(password);
    const compete = harness.pauseBeforePasswordWrite(otherPassword);
    const pending = first(request(setupPath, inputs[0]));
    let responses: Response[];
    let competing: Promise<Response> | undefined;
    try {
      await reachedGate(start, pending);
      competing = second(request(setupPath, inputs[1]));
      if (sameToken && !sameEmail) {
        const early = await Promise.race([
          competing,
          compete.reached.then(() => {
            throw new Error("A conflicting email reached the final write.");
          }),
        ]);
        expect(early.status).toBe(404);
      } else {
        await reachedGate(compete, competing);
      }
      expect(await (await first(request(statePath))).json()).toEqual({ setupComplete: false });
      expect(await harness.sql.get("select count(*) as count from user")).toEqual({ count: 0 });
    } finally {
      start.resume();
      compete.resume();
      responses = await Promise.all(competing === undefined ? [pending] : [pending, competing]);
    }

    expect(responses.map((response) => response.status).sort()).toEqual([201, 404]);
    const winner = responses[0]?.status === 201 ? 0 : 1;
    const loser = winner === 0 ? 1 : 0;
    const email = inputs[winner].email.toLowerCase();
    const owner = await harness.sql.get<{ readonly setup_admin_user_id: string }>(
      "select setup_admin_user_id from installation_state",
    );
    const id = owner?.setup_admin_user_id;
    expect(id).toEqual(expect.any(String));
    expect(await responses[winner]!.json()).toEqual({ id, email, role: "admin", disabled: false });
    expect(await harness.sql.all("select id, email from user")).toEqual([{ id, email }]);
    expect(await harness.sql.all("select user_id from account")).toEqual([{ user_id: id }]);
    expect(await harness.sql.all("select actor_id from content_actor_profiles")).toEqual([
      { actor_id: id },
    ]);
    expect(await harness.sql.get("select count(*) as count from mutation_guards")).toEqual({
      count: 0,
    });
    expect(
      await harness.sql.get(
        "select count(*) as count from setup_tokens where consumed_at is not null",
      ),
    ).toEqual({ count: sameToken ? 1 : 2 });
    const login = async (fetch: FetchRoute, input: (typeof inputs)[number]) =>
      fetch(request(signInPath, { email: input.email.toLowerCase(), password: input.password }));
    const accepted = await login(first, inputs[winner]);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({ user: { id, email } });
    expect((await login(second, inputs[loser])).status).toBe(401);
    expect((await first(request(setupPath, inputs[winner]))).status).toBe(404);
    expect((await second(request(setupPath, inputs[loser]))).status).toBe(404);
  },
}));

export const cases: readonly SecurityContractCase[] = [
  ...overlaps,
  {
    name: "setup routes recover from expiry, precommit interruption and a lost success response",
    async run(runtime, expect) {
      const harness = await runtime.open();
      const initial = await harness.openRoutes();
      const expired = await harness.security.createSetupToken();
      const gate = harness.pausePasswordHash(password);
      const pending = initial(
        request(setupPath, { email: adminEmail, password, token: expired.token }),
      );
      try {
        await reachedGate(gate, pending);
        harness.setNow(SECURITY_CONTRACT_EPOCH + hour);
      } finally {
        gate.resume();
      }
      const tooLate = await pending;
      expect(tooLate.status).toBe(404);
      const expiredBody = await tooLate.json();
      expect(expiredBody).toMatchObject({ error: { code: "NOT_FOUND" } });
      expect(await harness.sql.get("select count(*) as count from account")).toEqual({ count: 0 });

      const fresh = await harness.security.createSetupToken();
      const input = { email: adminEmail, password, token: fresh.token };
      await harness.sql.run(`
        create trigger interrupt_setup before update of setup_completed_at on installation_state
        begin select raise(abort, 'injected precommit failure'); end
      `);
      const interrupted = await initial(request(setupPath, input));
      expect(interrupted.status).toBe(500);
      const error = await interrupted.text();
      expect(JSON.parse(error)).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
      for (const privateValue of [adminEmail, password, fresh.token, "injected precommit failure"])
        expect(error).not.toContain(privateValue);

      await harness.reopenSecurity(true);
      const retry = await harness.openRoutes();
      const state = await retry(request(statePath));
      expect(state.headers.get("cache-control")).toBe("no-store");
      expect(await state.json()).toEqual({ setupComplete: false });
      const signIn = () => request(signInPath, { email: adminEmail, password });
      expect((await retry(signIn())).status).toBe(401);
      expect(await harness.sql.get("select count(*) as count from content_actor_profiles")).toEqual(
        { count: 0 },
      );
      await harness.sql.run("drop trigger interrupt_setup");

      // Discard the response at the transport boundary after the handler has run.
      const lost = await retry(request(setupPath, { ...input, email: "Admin@Lace.test" }));
      await lost.body?.cancel();
      const restarted = await harness.reopenSecurity(true);
      const recovered = await harness.openRoutes();
      expect(await (await recovered(request(statePath))).json()).toEqual({ setupComplete: true });
      const stale = await recovered(request(setupPath, input));
      expect(stale.status).toBe(404);
      expect(await stale.json()).toEqual(expiredBody);
      await expect(restarted.createSetupToken()).rejects.toMatchObject({ code: "NOT_FOUND" });
      const signedIn = await recovered(signIn());
      expect(signedIn.status).toBe(200);
      const owner = await harness.sql.get<{ readonly setup_admin_user_id: string }>(
        "select setup_admin_user_id from installation_state",
      );
      expect(await signedIn.json()).toMatchObject({
        user: { id: owner?.setup_admin_user_id, email: adminEmail },
      });
      expect(
        await harness.sql.get(
          "select count(*) as count from setup_tokens where consumed_at is null",
        ),
      ).toEqual({ count: 0 });
    },
  },
  {
    name: "operator review preserves an existing administrator roster and public setup stays ambiguous",
    async run(runtime, expect) {
      const harness = await runtime.open();
      const initial = await harness.openRoutes();
      const unknown = await initial(
        request(setupPath, { email: adminEmail, password, token: "A".repeat(43) }),
      );
      expect(unknown.status).toBe(404);
      const notFound = await unknown.json();
      const { setup, user: owner } = await bootstrapped(harness);
      const administrator = await createUserByInvitation(harness.security, {
        email: "additional-admin@lace.test",
        invitedBy: owner.id,
        password,
        role: "admin",
      });
      const snapshot = () => harness.sql.all("select id, password from account order by id");
      const credentials = await snapshot();
      const installed = await harness.reopenSecurity(true);
      const completed = await harness.openRoutes();
      expect(await (await completed(request(statePath))).json()).toEqual({ setupComplete: true });
      await expect(installed.createSetupToken()).rejects.toMatchObject({ code: "NOT_FOUND" });
      const retry = () => request(setupPath, { email: owner.email, password, token: setup.token });
      const closed = await completed(retry());
      expect(closed.status).toBe(404);
      expect(await closed.json()).toEqual(notFound);
      const roster = (await installed.listUsers({ limit: 50 })).items;
      expect(roster).toHaveLength(2);
      expect(roster).toEqual(expect.arrayContaining([owner, administrator]));
      expect(await harness.sql.get("select setup_admin_user_id from installation_state")).toEqual({
        setup_admin_user_id: owner.id,
      });
      expect(await snapshot()).toEqual(credentials);

      // Reconstruct an older incomplete installation with multiple plausible owners.
      await harness.sql.run(
        "update installation_state set setup_completed_at = null, setup_admin_user_id = null",
      );
      await harness.sql.run("update setup_tokens set consumed_at = null");
      const incomplete = await harness.reopenSecurity(true);
      const ambiguous = await harness.openRoutes();
      expect(await (await ambiguous(request(statePath))).json()).toEqual({ setupComplete: false });
      const refused = await ambiguous(retry());
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual(notFound);
      expect(await incomplete.isSetupComplete()).toBe(false);
      expect((await incomplete.listUsers({ limit: 50 })).items).toEqual(roster);
      expect(await snapshot()).toEqual(credentials);

      await harness.sql.run("update installation_state set setup_admin_user_id = ?", owner.id);
      const invalid = await ambiguous(retry());
      expect(invalid.status).toBe(500);
      const body = await invalid.text();
      expect(JSON.parse(body)).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
      for (const privateValue of [
        owner.id,
        owner.email,
        administrator.email,
        password,
        setup.token,
      ])
        expect(body).not.toContain(privateValue);
      expect(await snapshot()).toEqual(credentials);
    },
  },
];
