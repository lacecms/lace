import type { SecurityContractRuntime } from "@lacecms/test-utils";
import { contractSql } from "./test-support/contract-sql.js";
import { afterEach, expect, test, vi } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import { defineConfig } from "@lacecms/config";
import {
  SECURITY_CONTRACT_EPOCH,
  SECURITY_CONTRACT_ORIGIN,
  passwordHashGate,
  securityContractCases,
} from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import { createCloudflareWorker, D1FixedWindowRateLimiter, D1SecurityService } from "./index.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalCloudflare } from "./test-support/d1-test-harness.js";

const hashGate = passwordHashGate();
const writeGate = passwordHashGate();
vi.mock("better-auth/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("better-auth/crypto")>();
  return {
    ...actual,
    async hashPassword(value: string) {
      await hashGate.wait(value);
      const hash = await actual.hashPassword(value);
      await writeGate.wait(value);
      return hash;
    },
  };
});

const cleanups: (() => void | Promise<void>)[] = [];
let routeClient = 0;

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const runtime: SecurityContractRuntime = {
  async open() {
    const persistTo = await mkdtemp(join(tmpdir(), "lace-d1-security-"));
    cleanups.push(() => rm(persistTo, { recursive: true, force: true }));
    let local = await openLocalCloudflare({ persistTo });
    cleanups.push(() => local.dispose());
    let now = SECURITY_CONTRACT_EPOCH;
    return {
      limiter: (secret) => new D1FixedWindowRateLimiter(local.database, secret),
      pausePasswordHash: hashGate.pause,
      pauseBeforePasswordWrite: writeGate.pause,
      async openRoutes() {
        const client = `192.0.2.${++routeClient}`;
        const worker = createCloudflareWorker({
          clock: { now: () => unixMilliseconds(now) },
          config: await defineConfig({ content: [] }),
          logger: { log() {} },
        });
        const env = {
          DB: local.database,
          MEDIA: local.bucket,
          LACE_AUTH_SECRET: "test-auth-secret-that-is-long-enough-for-better-auth",
          LACE_PUBLIC_BASE_URL: SECURITY_CONTRACT_ORIGIN,
        };
        return (request) => {
          request.headers.set("cf-connecting-ip", client);
          return worker.fetch(request, env, { waitUntil() {} });
        };
      },
      verifyPassword,
      reopenSecurity: async (restart) => {
        if (restart) {
          await local.dispose();
          local = await openLocalCloudflare({ persistTo, migrate: false });
        }
        return new D1SecurityService(local.database, () => unixMilliseconds(now));
      },
      security: new D1SecurityService(local.database, () => unixMilliseconds(now)),
      setNow: (value) => {
        now = value;
      },
      get sql() {
        return contractSql(local.database);
      },
    };
  },
};

for (const contract of securityContractCases) {
  test(`local D1 security contract: ${contract.name}`, () => contract.run(runtime, expect), 60_000);
}
