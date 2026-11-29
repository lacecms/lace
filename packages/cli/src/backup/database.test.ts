import {
  migrateNodeDatabase,
  openNodeDatabase,
  openReadOnlyNodeDatabase,
} from "@lacecms/platform-node";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { captureDatabase } from "./database.js";
import { selectBackupTarget } from "./target.js";

const signal = new AbortController().signal;
let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "lace-backup-db-"));
});
afterEach(async () => rm(directory, { recursive: true, force: true }));

async function nodeTarget() {
  return selectBackupTarget(
    { target: "node", operatorEnv: undefined },
    {
      LACE_DATABASE_PATH: "source.sqlite",
      LACE_MINIO_BUCKET: "example-media",
      LACE_MINIO_ENDPOINT: "http://localhost:9000",
      LACE_MINIO_REGION: "us-east-1",
      LACE_MINIO_TIMEOUT_MS: "5000",
      LACE_MINIO_ACCESS_KEY: "private-id",
      LACE_MINIO_SECRET_KEY: "private-key",
    },
    directory,
  );
}

test("SQLite backup includes committed WAL changes and leaves the source intact", async () => {
  const source = join(directory, "source.sqlite");
  migrateNodeDatabase(source);
  const { connection } = openNodeDatabase(source);
  try {
    connection.exec(
      "create table backup_fixture (label text); insert into backup_fixture values ('committed');",
    );
    expect((await stat(source + "-wal")).size).toBeGreaterThan(0);
    const file = join(directory, "database.sqlite");
    const state = await captureDatabase(await nodeTarget(), file, signal);
    const snapshot = openReadOnlyNodeDatabase(file);
    try {
      expect(snapshot.prepare("select label from backup_fixture").get()).toEqual({
        label: "committed",
      });
      expect(state.ledger.length).toBeGreaterThan(0);
      expect(state.catalog.fingerprint.count).toBe(0);
      expect(
        (await readdir(directory)).filter((name) => name.startsWith("database.sqlite")),
      ).toEqual(["database.sqlite"]);
    } finally {
      snapshot.close();
    }
    expect((await stat(source + "-wal")).size).toBeGreaterThan(0);
  } finally {
    connection.close();
  }
});

test("SQLite capture rejects a missing or changed ledger before creating a DB payload", async () => {
  const source = join(directory, "source.sqlite");
  migrateNodeDatabase(source);
  const { connection } = openNodeDatabase(source);
  connection.exec("update __drizzle_migrations set hash = 'unexpected'");
  connection.close();
  await expect(
    captureDatabase(await nodeTarget(), join(directory, "database.sqlite"), signal),
  ).rejects.toMatchObject({
    reason: "migration-ledger-mismatch",
    exitCode: 5,
  });
  expect(await readdir(directory)).not.toContain("database.sqlite");
});

test("D1 export invokes only the explicit verified binding and token in a private config", async () => {
  const { checkedInMigrations } = await import("@lacecms/platform-node");
  const { RemoteD1Database } = await import("../operator/d1-transport.js");
  const accountId = "a".repeat(32);
  const databaseId = "12345678-abcd-1234-abcd-123456789abc";
  const wrangler = join(directory, "wrangler");
  const file = join(directory, "database.sql");
  await writeFile(
    wrangler,
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const config = args[args.indexOf("--config") + 1];
const output = args[args.indexOf("--output") + 1];
const env = Object.keys(process.env).filter((name) => /^(CLOUDFLARE|LACE|AWS|NODE_OPTIONS)/.test(name)).sort();
if (JSON.stringify(args) !== JSON.stringify(["d1", "export", "DB", "--remote", "--config", config, "--output", output]) ||
    JSON.stringify(JSON.parse(fs.readFileSync(config, "utf8"))) !== JSON.stringify({
      account_id: "${accountId}", d1_databases: [{ binding: "DB", database_id: "${databaseId}" }]
    }) || !fs.realpathSync(config).startsWith(process.cwd() + "/") || process.cwd() === ${JSON.stringify(directory)} ||
    JSON.stringify(env) !== JSON.stringify(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV"]) ||
    process.env.CLOUDFLARE_API_TOKEN !== "d1-token") process.exit(2);
fs.writeFileSync(output, "create table full_export (id integer);");
process.stdout.write("private signed URL should never escape");
`,
    { mode: 0o700 },
  );
  const d1 = new RemoteD1Database(
    { accountId, databaseId, apiToken: "d1-token" },
    async (_url, init) => {
      const query = JSON.parse(String(init?.body)).batch[0].sql;
      return Response.json({
        success: true,
        result: [
          {
            success: true,
            results: query.includes("d1_migrations")
              ? checkedInMigrations.map(({ name }) => ({ name }))
              : [],
          },
        ],
      });
    },
  );
  await captureDatabase(
    {
      identity: {
        kind: "cloudflare-remote",
        database: { accountId, databaseId },
        bucket: { accountId, jurisdiction: "eu", name: "source-media" },
      },
      bucket: {
        endpoint: "https://r2.invalid",
        region: "auto",
        name: "source-media",
        credentials: { accessKeyId: "private-r2-key", secretAccessKey: "private-r2-secret" },
      },
      timeout: 5000,
      wrangler,
      apiToken: "d1-token",
      d1,
    },
    file,
    signal,
  );
  expect(await readFile(file, "utf8")).toBe("create table full_export (id integer);");
  expect((await stat(file)).mode & 0o777).toBe(0o600);
});

test("D1 import takes its staged SQL file and sanitizes an interrupted provider process", async () => {
  const { RemoteD1Database } = await import("../operator/d1-transport.js");
  const { transferD1 } = await import("./wrangler.js");
  const accountId = "a".repeat(32);
  const databaseId = "12345678-abcd-1234-abcd-123456789abc";
  const apiToken = "d1-token";
  const d1 = new RemoteD1Database({ accountId, databaseId, apiToken });
  const file = join(directory, "database.sql");
  await writeFile(file, "create table populated (id integer); insert into populated values (42);", {
    mode: 0o600,
  });
  const wrangler = join(directory, "wrangler");
  const marker = join(directory, "imported");
  await writeFile(
    wrangler,
    `#!/usr/bin/env node
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const args = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(args[5], "utf8"));
if (JSON.stringify(args.slice(0, 5)) !== JSON.stringify(["d1", "execute", "DB", "--remote", "--config"]) ||
    args[6] !== "--file" || args[8] !== "--yes" || config.d1_databases[0].database_id !== "${databaseId}") process.exit(2);
const db = new DatabaseSync(":memory:");
db.exec(fs.readFileSync(args[7], "utf8"));
fs.writeFileSync(${JSON.stringify(marker)}, String(db.prepare("select id from populated").get().id));
`,
    { mode: 0o700 },
  );
  const target = {
    identity: {
      kind: "cloudflare-remote" as const,
      database: { accountId, databaseId },
      bucket: { accountId, jurisdiction: "eu" as const, name: "target-media" },
    },
    bucket: {
      name: "target-media",
      endpoint: "https://example.invalid",
      region: "auto",
      credentials: { accessKeyId: "key", secretAccessKey: "secret" },
    },
    timeout: 1000,
    wrangler,
    apiToken,
    d1,
  };
  await transferD1(target, file, "import", signal);
  expect(await readFile(marker, "utf8")).toBe("42");
  await writeFile(wrangler, "#!/bin/sh\necho private-provider-diagnostic >&2\nexit 9\n");
  await expect(transferD1(target, file, "import", signal)).rejects.toMatchObject({
    reason: "d1-import-failed",
    message: "Backup operation could not complete.",
  });
});
