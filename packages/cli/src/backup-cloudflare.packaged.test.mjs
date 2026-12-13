import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  accountId,
  alternateId,
  apiToken,
  controlledD1,
  privateProviderText,
  sourceId,
  targetId,
} from "./test-support/backup-d1-fixture.ts";
import {
  cli,
  controlledS3,
  original,
  originalHeaders,
  originalKey,
} from "./test-support/backup-fixture.ts";

const realWrangler = resolve(import.meta.dirname, "../../../apps/api/node_modules/.bin/wrangler");
let cwd;
let d1;
let r2;
let archive;
let preload;

async function select(kind, databaseId) {
  await writeFile(
    join(cwd, kind + ".jsonc"),
    JSON.stringify({
      account_id: accountId,
      d1_databases: [{ binding: "DB", database_id: databaseId }],
      r2_buckets: [{ binding: "MEDIA", bucket_name: kind + "-media", jurisdiction: "eu" }],
    }),
  );
  await writeFile(
    join(cwd, kind + ".env"),
    [
      "CLOUDFLARE_ACCOUNT_ID=" + accountId,
      "CLOUDFLARE_API_TOKEN=" + apiToken,
      "LACE_D1_DATABASE_ID=" + databaseId,
      "LACE_WRANGLER_CONFIG=" + kind + ".jsonc",
      "LACE_R2_ACCESS_KEY_ID=r2-fixture",
      "LACE_R2_SECRET_ACCESS_KEY=private-r2-secret",
      "LACE_R2_SESSION_TOKEN=private-r2-session",
    ].join("\n"),
    { mode: 0o600 },
  );
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "lace-backup-cloudflare-"));
  archive = join(cwd, "archive");
  preload = join(cwd, "controlled-provider.mjs");
  d1 = await controlledD1(join(cwd, "provider-source.sqlite"));
  r2 = await controlledS3({
    intercept({ request, response }) {
      if (
        request.headers.authorization?.includes("Credential=r2-fixture/") &&
        request.headers["x-amz-security-token"] === "private-r2-session"
      )
        return false;
      response.writeHead(403).end("<Error><Code>AccessDenied</Code></Error>");
      return true;
    },
  });
  r2.buckets.set(
    "source-media",
    new Map([[originalKey, { body: original, headers: originalHeaders }]]),
  );
  r2.buckets.set("target-media", new Map());
  await select("source", sourceId);
  await select("target", targetId);
  await mkdir(join(cwd, "node_modules", ".bin"), { recursive: true });
  const base = JSON.stringify(d1.endpoint + "/client/v4");
  await writeFile(
    join(cwd, "node_modules", ".bin", "wrangler"),
    `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
if (Object.keys(process.env).some((name) => name.startsWith("LACE_R2_"))) process.exit(2);
const result = spawnSync(${JSON.stringify(realWrangler)}, process.argv.slice(2), {
  stdio: "inherit",
  env: { ...process.env, CLOUDFLARE_API_BASE_URL: ${base}, CLOUDFLARE_BASE_URL: ${base} },
});
process.exit(result.status ?? 2);
`,
    { mode: 0o700 },
  );
  await writeFile(
    preload,
    `
import http from "node:http";
import https from "node:https";
const fetchProvider = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const input = new URL(url);
  if (input.origin !== "https://api.cloudflare.com") throw new Error("Unexpected D1 request.");
  return fetchProvider(new URL(input.pathname, ${JSON.stringify(d1.endpoint)}), init);
};
https.request = (options, callback) => {
  if (options.host !== "${accountId}.eu.r2.cloudflarestorage.com") throw new Error("Unexpected R2 endpoint.");
  const endpoint = new URL(${JSON.stringify(r2.endpoint)});
  return http.request({ ...options, protocol: endpoint.protocol, hostname: endpoint.hostname, port: endpoint.port, agent: false }, callback);
};
`,
  );
});
afterEach(async () => {
  await d1?.close();
  await r2?.close();
  await rm(cwd, { recursive: true, force: true });
});

async function run(args, operator = "target", overrides = {}) {
  const selected = {
    CLOUDFLARE_ACCOUNT_ID: undefined,
    CLOUDFLARE_API_TOKEN: undefined,
    LACE_D1_DATABASE_ID: undefined,
    LACE_WRANGLER_CONFIG: undefined,
    LACE_R2_ACCESS_KEY_ID: undefined,
    LACE_R2_SECRET_ACCESS_KEY: undefined,
    LACE_R2_SESSION_TOKEN: undefined,
    ...overrides,
  };
  const outcome = await cli(
    cwd,
    selected,
    [...args, "--target", "cloudflare-remote", "--operator-env", operator + ".env"],
    preload,
  );
  for (const secret of [
    privateProviderText,
    apiToken,
    "private-r2-secret",
    "private-r2-session",
    "INSERT INTO",
  ]) {
    expect(outcome.stdout + outcome.stderr).not.toContain(secret);
  }
  return outcome;
}

const create = () => run(["create", "--quiesced", "--output", archive], "source");
const plan = () => run(["restore", archive]);
const apply = (fingerprint) =>
  run(["restore", archive, "--apply", "--confirm-target", fingerprint]);

test("managed remote capture uses the D1 API, writes a private archive, and restores with the CLI", async () => {
  const modules = Object.fromEntries(
    ["runner-cloudflare", "runner-journal", "runner-coordinator", "runner", "database"].map(
      (name) => [
        name,
        pathToFileURL(resolve(import.meta.dirname, "../dist/backup", name + ".js")).href,
      ],
    ),
  );
  const runScript = join(cwd, "managed.mjs");
  await writeFile(
    runScript,
    `
import https from "node:https";
import http from "node:http";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createCloudflareRunner } from ${JSON.stringify(modules["runner-cloudflare"])};
import { openRunnerJournal } from ${JSON.stringify(modules["runner-journal"])};
import { hostCoordinator } from ${JSON.stringify(modules["runner-coordinator"])};
import { runNextBackup } from ${JSON.stringify(modules.runner)};
import { selectedRelease } from ${JSON.stringify(modules.database)};
const d1 = new URL(${JSON.stringify(d1.endpoint)});
const r2 = new URL(${JSON.stringify(r2.endpoint)});
const account = ${JSON.stringify(accountId)};
const databaseId = ${JSON.stringify(sourceId)};
const version = "12345678-0000-0000-0000-123456789abc";
const signal = AbortSignal.timeout(40_000);
const archiveDirectory = join(process.cwd(), "managed-output");
const stateDirectory = join(process.cwd(), "managed-state");
await mkdir(archiveDirectory, { mode: 0o700 });
await mkdir(stateDirectory, { mode: 0o700 });
const journal = await openRunnerJournal(stateDirectory);
const coordinator = hostCoordinator(journal);
const release = await selectedRelease();
let closed = false;
let drift = true;
const config = {
  target: "cloudflare-remote", origin: "https://worker.test", worker: "cms",
  operatorEnv: join(process.cwd(),"source.env"), runnerSecret: "r".repeat(43),
  workerReadToken: "fixture-worker-reader", archiveDirectory, stateDirectory,
  preflightSeconds: 10, drainSeconds: 10, captureSeconds: 30,
};
const provider = (result) => Response.json({success: true, result});
const originalFetch = fetch;
const request = async (value, options) => {
  const url = new URL(value);
  if (url.hostname === "worker.test") {
    if (url.pathname === "/health/ready") return new Response(null, {status: closed ? 503 : 200});
    if (options.headers.authorization !== "Bearer " + config.runnerSecret) throw new Error("runner auth");
    const action = JSON.parse(options.body);
    let result;
    if (action.kind === "latest") result = await coordinator.latest();
    if (action.kind === "heartbeat") result = await coordinator.heartbeat(action.ready);
    if (action.kind === "transition") result = await coordinator.transition(action.claim, action.change, signal);
    if (action.kind === "close") result = closed = true;
    if (action.kind === "drained") result = closed;
    if (action.kind === "open") { closed = false; result = true; }
    return Response.json({ release, version, result });
  }
  if (url.pathname.endsWith("/deployments"))
    return provider({deployments: [{versions: [{version_id: version, percentage: 100}]}]});
  if (url.pathname.endsWith("/versions/" + version))
    return provider({id: version, resources: {bindings: [
      {name: "DB", type: "d1", database_id: drift ? "unverified" : databaseId},
      {name: "MEDIA", type: "r2_bucket", bucket_name: "source-media", jurisdiction: "eu"},
      {name: "BACKUP_COORDINATOR", type: "durable_object_namespace", class_name: "LaceBackupCoordinator"},
    ]}});
  if (url.hostname === "export.test") {
    if (options.headers) throw new Error("unexpected credentials on download");
    return originalFetch(new URL(url.pathname + url.search, d1), options);
  }
  if (!closed || url.hostname !== "api.cloudflare.com") throw new Error("writer fence was not closed");
  const response = await originalFetch(new URL(url.pathname, d1), options);
  if (!url.pathname.endsWith("/export")) return response;
  const body = await response.json();
  body.result.result.signed_url = body.result.result.signed_url.replace(d1.origin, "https://export.test");
  return Response.json(body);
};
https.request = (options, callback) => {
  if (options.host !== account + ".eu.r2.cloudflarestorage.com" || !closed)
    throw new Error("unexpected R2 request");
  return http.request({...options, protocol: r2.protocol, hostname: r2.hostname, port: r2.port, agent: false}, callback);
};
try {
  const adapter = await createCloudflareRunner(config, journal, request);
  if (await adapter.available(signal)) throw new Error("binding drift was accepted");
  drift = false;
  if (!(await adapter.available(signal))) throw new Error("runner did not pass preflight");
  await coordinator.heartbeat(true);
  const result = await coordinator.request({actorId: "admin", idempotencyKey: "once", expectedLatestRunId: null});
  if (!(await runNextBackup(config, journal, adapter, signal))) throw new Error("runner did not recover");
  const status = await coordinator.status();
  if (closed || status.latestRun?.phase !== "succeeded") throw new Error("backup did not succeed");
  console.log(JSON.stringify({output: join(archiveDirectory, status.latestRun.id)}));
} finally {
  journal.close();
}
`,
  );
  const processResult = await promisify(execFile)(process.execPath, [runScript], {
    cwd,
    timeout: 45_000,
  });
  const output = JSON.parse(processResult.stdout.trim().split("\n").at(-1)).output;
  archive = output;
  const manifest = JSON.parse(await readFile(join(archive, "manifest.json"), "utf8"));
  expect(manifest).toMatchObject({
    completed: true,
    source: { kind: "cloudflare-remote" },
    totals: { objects: 1 },
  });
  const planned = await plan();
  expect(planned.result.code).toBe("RESTORE_PLANNED");
  const restored = await apply(planned.result.data.confirmTarget);
  expect(restored.result.code).toBe("RESTORE_VERIFIED");
}, 60_000);

test("pinned Wrangler exports and imports the populated Lace schema through controlled D1 and R2", async () => {
  const capture = await create();
  expect(
    capture,
    JSON.stringify({
      phase: capture.result.phase,
      reason: capture.result.reason,
      calls: d1.calls,
      objects: r2.calls,
    }),
  ).toMatchObject({
    exit: 0,
    result: { code: "BACKUP_CREATED", data: { totals: { objects: 1 } } },
  });
  const verifiedPlan = await plan();
  expect(verifiedPlan).toMatchObject({
    exit: 0,
    result: {
      code: "RESTORE_PLANNED",
      data: {
        destination: {
          database: { accountId, databaseId: targetId },
          bucket: { accountId, name: "target-media", jurisdiction: "eu" },
        },
      },
    },
  });
  expect(d1.target.prepare("select name from sqlite_schema").all()).toEqual([{ name: "_cf_KV" }]);
  const restored = await apply(verifiedPlan.result.data.confirmTarget);
  expect(restored).toMatchObject({
    exit: 0,
    result: { code: "RESTORE_VERIFIED", phase: "restored" },
  });
  for (const table of [
    "d1_migrations",
    "entry_trash_state",
    "content_entries",
    "content_snapshots",
    "content_media_references",
    "media",
  ]) {
    expect(d1.target.prepare("select * from " + table).all()).toEqual(
      d1.source.prepare("select * from " + table).all(),
    );
  }
  expect(d1.calls.filter(({ action }) => action !== "query")).toEqual([
    { database: sourceId, action: "export" },
    { database: targetId, action: "import" },
    { database: targetId, action: "import" },
  ]);
  expect(r2.buckets.get("target-media").get(originalKey)).toEqual({
    body: original,
    headers: originalHeaders,
  });
}, 25_000);

test("D1 import failure reports partial state and leaves the uploaded media and source intact", async () => {
  expect((await create()).exit).toBe(0);
  const preview = await plan();
  const fingerprint = preview.result.data.confirmTarget;
  d1.faults.import = true;
  const failed = await apply(fingerprint);
  expect(failed).toMatchObject({
    exit: 6,
    result: {
      partial: true,
      phase: "database-write",
      reason: "d1-import-failed",
      data: { affectedStores: ["media", "database"] },
    },
  });
  expect(r2.buckets.get("target-media").get(originalKey).body).toEqual(original);
  expect(r2.buckets.get("source-media").get(originalKey).body).toEqual(original);
  expect((await apply(fingerprint)).result.reason).toBe("nonempty-bucket");
}, 25_000);

test("D1 refuses source, populated and changed destination bindings before mutation", async () => {
  expect((await create()).exit).toBe(0);
  await select("target", sourceId);
  expect((await plan()).result.reason).toBe("source-resource-selected");
  await select("target", targetId);
  d1.target.exec("create table occupied (name text)");
  expect((await plan()).result.reason).toBe("nonempty-or-unverified-d1");
  d1.target.exec("drop table occupied");
  const preview = await plan();
  await select("target", alternateId);
  expect((await apply(preview.result.data.confirmTarget)).result.reason).toBe(
    "confirmation-mismatch",
  );
  expect(d1.calls.some(({ action }) => action === "import")).toBe(false);
  expect(r2.buckets.get("target-media").size).toBe(0);
}, 25_000);

test("D1 and R2 provider failures remain sanitized and never publish a manifest", async () => {
  d1.faults.query = true;
  expect(await create()).toMatchObject({ exit: 6, result: { phase: "target", ok: false } });
  await expect(access(archive)).rejects.toMatchObject({ code: "ENOENT" });
  d1.faults.query = false;
  d1.faults.export = true;
  expect(await create()).toMatchObject({
    exit: 6,
    result: { phase: "database", reason: "d1-export-failed" },
  });
  await expect(access(join(archive, "manifest.json"))).rejects.toMatchObject({ code: "ENOENT" });
  d1.faults.export = false;
  const alternative = join(cwd, "media-error");
  expect(
    await run(["create", "--quiesced", "--output", alternative], "source", {
      LACE_R2_ACCESS_KEY_ID: "denied",
    }),
  ).toMatchObject({ exit: 6, result: { phase: "media", ok: false } });
  await expect(access(join(alternative, "manifest.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await readFile(join(archive, "database.sql"), "utf8").catch(() => "")).toBe("");
}, 25_000);
