import type { SecurityContractRuntime } from "@lacecms/test-utils";
import { contractSql } from "./test-support/contract-sql.js";
import { afterEach, expect, test, vi } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@lacecms/config";
import {
  SECURITY_CONTRACT_EPOCH,
  SECURITY_CONTRACT_ORIGIN,
  passwordHashGate,
  securityContractCases,
} from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import {
  NodeFixedWindowRateLimiter,
  NodeSecurityService,
  SystemNodeClock,
  createNodeRuntime,
  migrateNodeDatabase,
  openNodeDatabase,
  parseNodeRuntimeSettings,
} from "./index.js";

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

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const runtime: SecurityContractRuntime = {
  async open() {
    const directory = await mkdtemp(join(tmpdir(), "lace-security-contract-"));
    const databasePath = join(directory, "lace.sqlite");
    migrateNodeDatabase(databasePath);
    const { connection } = openNodeDatabase(databasePath);
    let activeConnection = connection;
    cleanups.push(async () => {
      if (connection.open) connection.close();
      await rm(directory, { force: true, recursive: true });
    });
    let now = SECURITY_CONTRACT_EPOCH;
    const routed = new Set<ReturnType<typeof createNodeRuntime>>();
    const closeRoutes = () => {
      for (const runtime of routed) runtime.close();
      routed.clear();
    };
    cleanups.push(closeRoutes);
    return {
      limiter: (secret) => new NodeFixedWindowRateLimiter(connection, secret),
      pausePasswordHash: hashGate.pause,
      pauseBeforePasswordWrite: writeGate.pause,
      async openRoutes() {
        const config = await defineConfig({ content: [] });
        if (!vi.isMockFunction(SystemNodeClock.prototype.now)) {
          const clock = vi
            .spyOn(SystemNodeClock.prototype, "now")
            .mockImplementation(() => unixMilliseconds(now));
          cleanups.push(() => {
            clock.mockRestore();
          });
        }
        const runtime = createNodeRuntime({
          config,
          logger: { log() {} },
          settings: parseNodeRuntimeSettings({
            LACE_AUTH_SECRET: "test-auth-secret-that-is-long-enough-for-better-auth",
            LACE_DATABASE_PATH: databasePath,
            LACE_MINIO_ACCESS_KEY: "test-access-key",
            LACE_MINIO_BUCKET: "lace-media",
            LACE_MINIO_ENDPOINT: "http://minio.test:9000",
            LACE_MINIO_REGION: "us-east-1",
            LACE_MINIO_SECRET_KEY: "test-secret-key",
            LACE_MINIO_TIMEOUT_MS: "1000",
            LACE_PUBLIC_BASE_URL: SECURITY_CONTRACT_ORIGIN,
          }),
        });
        routed.add(runtime);
        return async (request) => runtime.app.fetch(request);
      },
      verifyPassword,
      reopenSecurity: async (restart) => {
        if (restart) {
          closeRoutes();
          activeConnection.close();
        }
        const reopened = openNodeDatabase(databasePath);
        cleanups.push(() => {
          if (reopened.connection.open) reopened.connection.close();
        });
        if (restart) activeConnection = reopened.connection;
        return new NodeSecurityService(reopened.connection, () => unixMilliseconds(now));
      },
      security: new NodeSecurityService(connection, () => unixMilliseconds(now)),
      setNow: (value) => {
        now = value;
      },
      get sql() {
        return contractSql(activeConnection);
      },
    };
  },
};

for (const contract of securityContractCases) {
  test(`Node SQLite security contract: ${contract.name}`, () => contract.run(runtime, expect));
}
