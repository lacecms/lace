import type { SecurityContractRuntime } from "@lacecms/test-utils";
import { contractSql } from "./test-support/contract-sql.js";
import { afterEach, expect, test, vi } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import {
  SECURITY_CONTRACT_EPOCH,
  passwordHashGate,
  securityContractCases,
} from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import { D1FixedWindowRateLimiter, D1SecurityService } from "./index.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalCloudflare } from "./test-support/d1-test-harness.js";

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
    const persistTo = await mkdtemp(join(tmpdir(), "lace-d1-security-"));
    cleanups.push(() => rm(persistTo, { recursive: true, force: true }));
    const { database, dispose } = await openLocalCloudflare({ persistTo });
    let disposed = false;
    cleanups.push(async () => {
      if (!disposed) await dispose();
    });
    let now = SECURITY_CONTRACT_EPOCH;
    return {
      limiter: (secret) => new D1FixedWindowRateLimiter(database, secret),
      pausePasswordHash: hashGate.pause,
      verifyPassword,
      reopenSecurity: async (restart) => {
        if (!restart) return new D1SecurityService(database, () => unixMilliseconds(now));
        await dispose();
        disposed = true;
        const reopened = await openLocalCloudflare({ persistTo, migrate: false });
        cleanups.push(reopened.dispose);
        return new D1SecurityService(reopened.database, () => unixMilliseconds(now));
      },
      security: new D1SecurityService(database, () => unixMilliseconds(now)),
      setNow: (value) => {
        now = value;
      },
      sql: contractSql(database),
    };
  },
};

for (const contract of securityContractCases) {
  test(`local D1 security contract: ${contract.name}`, () => contract.run(runtime, expect), 60_000);
}
