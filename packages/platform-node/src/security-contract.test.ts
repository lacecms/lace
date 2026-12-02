import type { SecurityContractRuntime } from "@lacecms/test-utils";
import { contractSql } from "./test-support/contract-sql.js";
import { afterEach, expect, test, vi } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SECURITY_CONTRACT_EPOCH,
  passwordHashGate,
  securityContractCases,
} from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import {
  NodeFixedWindowRateLimiter,
  NodeSecurityService,
  migrateNodeDatabase,
  openNodeDatabase,
} from "./index.js";

const hashGate = passwordHashGate();
vi.mock("better-auth/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("better-auth/crypto")>();
  return {
    ...actual,
    async hashPassword(value: string) {
      await hashGate.wait(value);
      return actual.hashPassword(value);
    },
  };
});

const cleanups: (() => void | Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const runtime: SecurityContractRuntime = {
  async open() {
    const directory = await mkdtemp(join(tmpdir(), "lace-security-contract-"));
    const databasePath = join(directory, "lace.sqlite");
    migrateNodeDatabase(databasePath);
    const { connection } = openNodeDatabase(databasePath);
    cleanups.push(async () => {
      if (connection.open) connection.close();
      await rm(directory, { force: true, recursive: true });
    });
    let now = SECURITY_CONTRACT_EPOCH;
    return {
      limiter: (secret) => new NodeFixedWindowRateLimiter(connection, secret),
      pausePasswordHash: hashGate.pause,
      verifyPassword,
      reopenSecurity: async (restart) => {
        if (restart) connection.close();
        const reopened = openNodeDatabase(databasePath);
        cleanups.push(() => {
          reopened.connection.close();
        });
        return new NodeSecurityService(reopened.connection, () => unixMilliseconds(now));
      },
      security: new NodeSecurityService(connection, () => unixMilliseconds(now)),
      setNow: (value) => {
        now = value;
      },
      sql: contractSql(connection),
    };
  },
};

for (const contract of securityContractCases) {
  test(`Node SQLite security contract: ${contract.name}`, () => contract.run(runtime, expect));
}
