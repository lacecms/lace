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
import { hashPassword, verifyPassword } from "better-auth/crypto";
import type { D1Database } from "../d1/database.js";
import { digest, randomHex } from "./secrets.js";
import { bindStatement } from "./statements.js";

export async function bootstrapD1(
  database: D1Database,
  clock: () => UnixMilliseconds,
  input: Parameters<AccountSecurityPort["bootstrap"]>[0],
): ReturnType<AccountSecurityPort["bootstrap"]> {
  const bind = (sql: string, ...params: unknown[]) => bindStatement(database, sql, ...params);
  const email = normalizedEmail(input.email);
  const [tokenHash, emailHash] = await Promise.all([digest(input.token), digest(email)]);
  const claimTime = Number(clock());
  const [claim, candidates, inconsistent] = await database.batch([
    bind(CLAIM_SETUP_TOKEN_SQL, emailHash, claimTime, tokenHash, claimTime, emailHash),
    bind(`${LEGACY_SETUP_USER_SQL} and ${OPEN_SETUP_SQL}`, tokenHash, emailHash, claimTime, email),
    bind(INCONSISTENT_SETUP_STATE_SQL),
  ]);
  if (inconsistent?.results[0] !== undefined)
    throw new InvariantError("Installation setup marker is inconsistent.");
  const legacy = candidates?.results[0] as LegacySetupUser | undefined;
  if (claim?.meta.changes !== 1 && legacy === undefined) throw new AccountError("NOT_FOUND");

  const id = legacy?.id ?? randomHex(16);
  const password = legacy?.password ?? (await hashPassword(input.password));
  if (legacy !== undefined && !(await verifyPassword({ hash: password, password: input.password })))
    throw new AccountError("NOT_FOUND");

  const guard = `setup:${randomHex(16)}`;
  const admitted = "exists (select 1 from mutation_guards where token = ?)";
  const now = Number(clock());
  const eligibility =
    legacy === undefined
      ? bind(
          `insert into mutation_guards (token, created_at) select ?, ?
           where ${OPEN_SETUP_SQL} and ${EMPTY_SETUP_SQL} and ${LIVE_SETUP_CLAIM_SQL}`,
          guard,
          now,
          tokenHash,
          emailHash,
          now,
        )
      : bind(
          `insert into mutation_guards (token, created_at) select ?, ?
           where ${OPEN_SETUP_SQL} and exists (
             ${LEGACY_SETUP_USER_SQL} and user.id = ? and credential.password = ?
           )`,
          guard,
          now,
          tokenHash,
          emailHash,
          now,
          email,
          id,
          password,
        );
  // An admitted zero-row write must reject the entire batch, just like a
  // constraint error in one of the mutations.
  const requireOneChange = () =>
    bind(
      `insert into mutation_guards (token, created_at) select null, 0
       where changes() <> 1 and ${admitted}`,
      guard,
    );
  const createAccount =
    legacy === undefined
      ? [
          bind(
            `insert into user (id, name, email, email_verified, role, disabled, created_at, updated_at)
             select ?, ?, ?, 0, 'admin', 0, ?, ? where ${admitted}`,
            id,
            email,
            email,
            now,
            now,
            guard,
          ),
          requireOneChange(),
          bind(
            `insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
             select ?, ?, 'credential', ?, ?, ?, ? where ${admitted}`,
            `credential-${id}`,
            id,
            id,
            password,
            now,
            now,
            guard,
          ),
          requireOneChange(),
        ]
      : [];
  const committedUser = `${COMMITTED_SETUP_USER_SQL} and ${admitted}`;
  const committedParams = [id, now, tokenHash, now, guard];
  const writes = [
    eligibility,
    ...createAccount,
    bind(
      `update installation_state set setup_completed_at = ?, setup_admin_user_id = ?
       where singleton_key = 1 and ${admitted}`,
      now,
      id,
      guard,
    ),
    requireOneChange(),
    bind(
      `update setup_tokens set consumed_at = ? where consumed_at is null and ${admitted}`,
      now,
      guard,
    ),
    bind(
      `insert into mutation_guards (token, created_at) select null, 0
       where ${admitted} and not exists (${committedUser})`,
      guard,
      ...committedParams,
    ),
  ];
  const results = await database.batch([
    ...writes,
    bind(committedUser, ...committedParams),
    bind("delete from mutation_guards where token = ?", guard),
    bind(`insert into mutation_guards (token, created_at) select null, 0 where ${admitted}`, guard),
    bind(INCONSISTENT_SETUP_STATE_SQL),
  ]);
  if (results.at(-1)?.results[0] !== undefined)
    throw new InvariantError("Installation setup marker is inconsistent.");
  if (results[0]?.meta.changes !== 1) throw new AccountError("NOT_FOUND");
  const user = results[writes.length]?.results[0];
  if (user === undefined) throw new InvariantError("First administrator result was missing.");
  return Object.freeze({ user: managedUser(user) });
}
