import type { AccountSecurityPort } from "@lacecms/application";
import { InvariantError } from "@lacecms/content";
import {
  CLAIM_SETUP_TOKEN_SQL,
  COMMITTED_SETUP_USER_SQL,
  EMPTY_SETUP_SQL,
  INCONSISTENT_SETUP_STATE_SQL,
  LEGACY_SETUP_USER_SQL,
  LIVE_SETUP_CLAIM_SQL,
  OPEN_SETUP_SQL,
  managedUser,
  normalizedEmail,
  type LegacySetupUser,
} from "@lacecms/db";
import { AccountError, type UnixMilliseconds } from "@lacecms/domain";
import type Database from "better-sqlite3";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { randomBytes } from "node:crypto";
import { digest } from "./secrets.js";

export async function bootstrapNode(
  connection: Database.Database,
  clock: () => UnixMilliseconds,
  input: Parameters<AccountSecurityPort["bootstrap"]>[0],
): ReturnType<AccountSecurityPort["bootstrap"]> {
  const email = normalizedEmail(input.email);
  const tokenHash = digest(input.token);
  const emailHash = digest(email);
  const legacyQuery = connection.prepare<unknown[], LegacySetupUser>(
    `${LEGACY_SETUP_USER_SQL} and ${OPEN_SETUP_SQL}`,
  );
  const legacy = connection
    .transaction(() => {
      const now = Number(clock());
      const claim = connection
        .prepare(CLAIM_SETUP_TOKEN_SQL)
        .run(emailHash, now, tokenHash, now, emailHash);
      if (claim.changes === 1) return undefined;
      if (connection.prepare(INCONSISTENT_SETUP_STATE_SQL).get() !== undefined)
        throw new InvariantError("Installation setup marker is inconsistent.");
      const candidate = legacyQuery.get(tokenHash, emailHash, now, email);
      if (candidate === undefined) throw new AccountError("NOT_FOUND");
      return candidate;
    })
    .immediate();

  const id = legacy?.id ?? randomBytes(16).toString("hex");
  const password = legacy?.password ?? (await hashPassword(input.password));
  if (legacy !== undefined && !(await verifyPassword({ hash: password, password: input.password })))
    throw new AccountError("NOT_FOUND");

  return connection
    .transaction(() => {
      const now = Number(clock());
      if (connection.prepare(INCONSISTENT_SETUP_STATE_SQL).get() !== undefined)
        throw new InvariantError("Installation setup marker is inconsistent.");
      // Recheck the claim and the account population after hashing, under the write lock.
      if (legacy === undefined) {
        const admitted = connection
          .prepare(
            `select 1 where ${OPEN_SETUP_SQL} and ${EMPTY_SETUP_SQL} and ${LIVE_SETUP_CLAIM_SQL}`,
          )
          .get(tokenHash, emailHash, now);
        if (admitted === undefined) throw new AccountError("NOT_FOUND");
        const user = connection
          .prepare(
            "insert into user (id, name, email, email_verified, role, disabled, created_at, updated_at) values (?, ?, ?, 0, 'admin', 0, ?, ?)",
          )
          .run(id, email, email, now, now);
        const credential = connection
          .prepare(
            "insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at) values (?, ?, 'credential', ?, ?, ?, ?)",
          )
          .run(`credential-${id}`, id, id, password, now, now);
        if (user.changes !== 1 || credential.changes !== 1)
          throw new InvariantError("First administrator writes were incomplete.");
      } else {
        const current = legacyQuery.get(tokenHash, emailHash, now, email);
        if (current?.id !== id || current.password !== password)
          throw new AccountError("NOT_FOUND");
      }

      const completed = connection
        .prepare(
          "update installation_state set setup_completed_at = ?, setup_admin_user_id = ? where singleton_key = 1",
        )
        .run(now, id);
      connection
        .prepare("update setup_tokens set consumed_at = ? where consumed_at is null")
        .run(now);
      const user = connection
        .prepare<unknown[], Record<string, unknown>>(COMMITTED_SETUP_USER_SQL)
        .get(id, now, tokenHash, now);
      if (completed.changes !== 1 || user === undefined)
        throw new InvariantError("First administrator writes were incomplete.");
      return Object.freeze({ user: managedUser(user) });
    })
    .immediate();
}
