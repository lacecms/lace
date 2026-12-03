import type { SecurityService } from "@lacecms/application";
import { unixMilliseconds } from "@lacecms/domain";
import {
  bootstrapped,
  createUserByInvitation,
  hour,
  insertSession,
  password,
  passwordMatches,
  SECURITY_CONTRACT_EPOCH,
  sessionIds,
  type SecurityContractCase,
  type SecurityContractHarness,
} from "./harness.js";

// Keep the clock fixed so results depend on commit order, not timestamps.
const now = unixMilliseconds(SECURITY_CONTRACT_EPOCH);
const changedPassword = "new authenticated password";
const resetPassword = "new recovered password";

async function issue(
  security: SecurityService,
  target: { email: string } | { userId: string },
  requestedBy?: string,
) {
  const result = await security.issuePasswordReset({
    now,
    target,
    ...(requestedBy === undefined ? {} : { requestedBy }),
  });
  if (result.status !== "issued") throw new Error(`Reset issuance returned ${result.status}.`);
  return result.token;
}

function confirm(
  security: SecurityService,
  token: Awaited<ReturnType<typeof issue>>,
  candidate = resetPassword,
) {
  return security.confirmPasswordReset({ now, password: candidate, token });
}

async function editor(harness: SecurityContractHarness, invitedBy: string) {
  return createUserByInvitation(harness.security, {
    email: "editor@lace.test",
    invitedBy,
    password,
    role: "editor",
  });
}

function createImportGrant(security: SecurityService, createdBy: string) {
  return security.createImportToken({
    capabilities: ["content:import"],
    createdBy,
    expiresAt: unixMilliseconds(now + hour),
    name: "test import",
    now,
  });
}

function grantState(harness: SecurityContractHarness, userId: string, tokenId: string) {
  return harness.sql.get(
    `select (select generation from oauth_user_authority where user_id = ?) as generation,
            (select revoked_at from api_tokens where id = ?) as revoked_at`,
    userId,
    tokenId,
  );
}

function waitForHash(gate: { reached: Promise<void> }, pending: Promise<unknown>) {
  return Promise.race([
    gate.reached,
    pending.then(() => {
      throw new Error("The write finished without reaching the password hash gate.");
    }),
  ]);
}

export const cases: readonly SecurityContractCase[] = [
  {
    name: "password-change recovery cleanup is independent of session choices and grant counts",
    async run(runtime, expect) {
      const harness = await runtime.open();
      const { security } = harness;
      const { user: admin } = await bootstrapped(harness);
      const other = await editor(harness, admin.id);
      const otherReset = await issue(security, { email: other.email });
      await insertSession(harness, { id: "other", userId: other.id });
      await security.updateUser({ disabled: false, role: "viewer", userId: other.id });

      const grant = await createImportGrant(security, admin.id);
      const publicReset = await issue(security, { email: admin.email });
      await insertSession(harness, { id: "current", userId: admin.id });
      await insertSession(harness, { id: "second", userId: admin.id });
      const change = {
        currentPassword: password,
        newPassword: changedPassword,
        now,
        userId: admin.id,
      };
      await expect(security.disableUser({ userId: admin.id })).rejects.toMatchObject({
        code: "LAST_ADMIN_PROTECTED",
      });
      await expect(
        security.changePassword({ ...change, currentPassword: "wrong password" }),
      ).resolves.toEqual({ status: "invalid_credentials" });
      expect(
        await harness.sql.get(
          "select count(*) as count from password_reset_tokens where user_id = ? and consumed_at is null",
          admin.id,
        ),
      ).toEqual({ count: 1 });
      expect(await sessionIds(harness, admin.id)).toEqual(["current", "second"]);

      await expect(security.changePassword(change)).resolves.toEqual({
        status: "changed",
        revoked: 0,
      });
      await expect(confirm(security, publicReset)).resolves.toEqual({ status: "invalid" });
      expect(await passwordMatches(harness, admin.id, changedPassword)).toBe(true);
      expect(await sessionIds(harness, admin.id)).toEqual(["current", "second"]);
      expect(await grantState(harness, admin.id, grant.id)).toEqual({
        generation: null,
        revoked_at: null,
      });

      const adminReset = await issue(security, { userId: admin.id }, admin.id);
      await expect(
        security.changePassword({
          ...change,
          currentPassword: changedPassword,
          newPassword: password,
          keepSessionId: "current",
        }),
      ).resolves.toEqual({ status: "changed", revoked: 1 });
      await expect(confirm(security, adminReset)).resolves.toEqual({ status: "invalid" });
      expect(await sessionIds(harness, admin.id)).toEqual(["current"]);
      expect(await grantState(harness, admin.id, grant.id)).toEqual({
        generation: 1,
        revoked_at: now,
      });

      const next = await issue(security, { email: admin.email });
      await expect(
        security.changePassword({ ...change, keepSessionId: "current" }),
      ).resolves.toEqual({ status: "changed", revoked: 0 });
      await expect(confirm(security, next)).resolves.toEqual({ status: "invalid" });
      const fresh = await issue(security, { email: admin.email });
      await expect(confirm(security, fresh)).resolves.toEqual({
        status: "reset",
        userId: admin.id,
      });
      expect(await sessionIds(harness, other.id)).toEqual(["other"]);
      await expect(confirm(security, otherReset)).resolves.toEqual({
        status: "reset",
        userId: other.id,
      });
    },
  },
  {
    name: "first-password and legacy reset links stay invalid after reactivation and restart",
    async run(runtime, expect) {
      const harness = await runtime.open();
      const { security } = harness;
      const { user: admin } = await bootstrapped(harness);
      const first = await security.createUser({
        email: "first@lace.test",
        role: "editor",
        requestedBy: admin.id,
        now,
      });
      if (first.status !== "created") throw new Error("Expected a first-password link.");
      await security.disableUser({ userId: first.user.id });
      expect(
        await harness.sql.get(
          "select count(*) as count from password_reset_tokens where user_id = ? and consumed_at is null",
          first.user.id,
        ),
      ).toEqual({ count: 0 });
      await expect(confirm(security, first.token)).resolves.toEqual({ status: "invalid" });
      await security.updateUser({ disabled: false, userId: first.user.id });

      const other = await editor(harness, admin.id);
      const legacy = await issue(security, { email: other.email });
      // Simulate state at rollout for an account still disabled by an older version.
      await harness.sql.run("update user set disabled = 1 where id = ?", other.id);
      await security.updateUser({ disabled: false, userId: other.id });

      const reopened = await harness.reopenSecurity(true);
      await expect(confirm(reopened, first.token)).resolves.toEqual({ status: "invalid" });
      await expect(confirm(reopened, legacy)).resolves.toEqual({ status: "invalid" });
      const fresh = await issue(reopened, { userId: first.user.id }, admin.id);
      await expect(confirm(reopened, fresh)).resolves.toEqual({
        status: "reset",
        userId: first.user.id,
      });
      await expect(confirm(reopened, fresh)).resolves.toEqual({ status: "invalid" });
      const freshPublic = await issue(reopened, { email: other.email });
      await expect(confirm(reopened, freshPublic)).resolves.toEqual({
        status: "reset",
        userId: other.id,
      });
    },
  },
  {
    name: "a password change or disable committed first leaves pending confirmation no authority",
    async run(runtime, expect) {
      const harness = await runtime.open();
      const { security } = harness;
      const { user: admin } = await bootstrapped(harness);
      const user = await editor(harness, admin.id);
      await insertSession(harness, { id: "current", userId: user.id });
      const grant = await createImportGrant(security, user.id);

      const beforeChange = await issue(security, { email: user.email });
      const first = harness.pausePasswordHash(resetPassword);
      const pendingChange = confirm(security, beforeChange);
      try {
        await waitForHash(first, pendingChange);
        await expect(
          security.changePassword({
            currentPassword: password,
            newPassword: changedPassword,
            now,
            userId: user.id,
          }),
        ).resolves.toEqual({ status: "changed", revoked: 0 });
      } finally {
        first.resume();
      }
      await expect(pendingChange).resolves.toEqual({ status: "invalid" });
      expect(await passwordMatches(harness, user.id, changedPassword)).toBe(true);
      expect(await sessionIds(harness, user.id)).toEqual(["current"]);
      expect(await grantState(harness, user.id, grant.id)).toEqual({
        generation: null,
        revoked_at: null,
      });

      const beforeDisable = await issue(security, { userId: user.id }, admin.id);
      const second = harness.pausePasswordHash(resetPassword);
      const pendingDisable = confirm(security, beforeDisable);
      let fresh;
      try {
        await waitForHash(second, pendingDisable);
        await security.disableUser({ userId: user.id });
        await security.updateUser({ disabled: false, userId: user.id });
        fresh = await issue(security, { userId: user.id }, admin.id);
        await insertSession(harness, { id: "after-enable", userId: user.id });
      } finally {
        second.resume();
      }
      await expect(pendingDisable).resolves.toEqual({ status: "invalid" });
      expect(await passwordMatches(harness, user.id, changedPassword)).toBe(true);
      expect(await sessionIds(harness, user.id)).toEqual(["after-enable"]);
      expect(await grantState(harness, user.id, grant.id)).toEqual({
        generation: 1,
        revoked_at: now,
      });
      await expect(confirm(security, fresh)).resolves.toEqual({ status: "reset", userId: user.id });
    },
  },
  {
    name: "a password change losing its credential compare-and-set preserves later recovery",
    async run(runtime, expect) {
      const harness = await runtime.open();
      const { security } = harness;
      const { user: admin } = await bootstrapped(harness);
      const old = await issue(security, { email: admin.email });
      const oldGrant = await createImportGrant(security, admin.id);
      await insertSession(harness, { id: "before", userId: admin.id });

      const gate = harness.pausePasswordHash(changedPassword);
      const pending = security.changePassword({
        currentPassword: password,
        newPassword: changedPassword,
        keepSessionId: "before",
        now,
        userId: admin.id,
      });
      let fresh, freshGrant;
      try {
        await waitForHash(gate, pending);
        await expect(confirm(security, old)).resolves.toEqual({
          status: "reset",
          userId: admin.id,
        });
        expect(await sessionIds(harness, admin.id)).toEqual([]);
        expect(await grantState(harness, admin.id, oldGrant.id)).toEqual({
          generation: 1,
          revoked_at: now,
        });
        fresh = await issue(security, { email: admin.email });
        freshGrant = await createImportGrant(security, admin.id);
        await insertSession(harness, { id: "after", userId: admin.id });
      } finally {
        gate.resume();
      }
      await expect(pending).resolves.toEqual({ status: "invalid_credentials" });
      expect(await passwordMatches(harness, admin.id, resetPassword)).toBe(true);
      expect(await sessionIds(harness, admin.id)).toEqual(["after"]);
      expect(await grantState(harness, admin.id, freshGrant.id)).toEqual({
        generation: 1,
        revoked_at: null,
      });
      await expect(confirm(security, fresh, password)).resolves.toEqual({
        status: "reset",
        userId: admin.id,
      });
    },
  },
];
