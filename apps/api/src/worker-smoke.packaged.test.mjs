import { afterAll, beforeAll, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { crc32, deflateSync } from "node:zlib";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { appDirectory, buildWorkerBundle } from "./test-support/worker-bundle-harness.ts";
import { readCompleteBuildExport } from "@lacecms/test-utils";
import { controlledS3, hash } from "../../../packages/cli/src/test-support/backup-fixture.ts";
import { populatedDump } from "../../../packages/cli/src/test-support/backup-d1-fixture.ts";
import { createCloudflareRunner } from "../../../packages/cli/dist/backup/runner-cloudflare.js";
import { openRunnerJournal } from "../../../packages/cli/dist/backup/runner-journal.js";
import { runNextBackup } from "../../../packages/cli/dist/backup/runner.js";

const run = promisify(execFile);
const repositoryRoot = join(appDirectory, "..", "..");
const origin = "https://cms.lace.test";
const hook = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/smoke-hook-secret";
const secret = "smoke-test-auth-secret-that-is-long-enough-for-better-auth";
const password = "correct horse battery staple";
const backupSecret = "b".repeat(43);
const workerVersion = "12345678-0000-0000-0000-123456789abc";
const hookCalls = [];
const emailCalls = [];
let built;
let state;
let miniflare;
let workerOptions;
let setupToken;
let cookie;

/** A structurally valid 3×2 RGB PNG, so upload exercises the Worker image inspector. */
function png() {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(3, 0);
  header.writeUInt32BE(2, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(2 * (1 + 3 * 3), 7);
  rows[0] = 0;
  rows[10] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function prepare() {
  const { stdout } = await run(
    process.execPath,
    [join(appDirectory, "dist", "cloudflare-local.js"), "prepare", "--persist-to", state],
    { cwd: repositoryRoot },
  );
  return stdout;
}

async function call(path, init = {}) {
  const headers = new Headers(init.headers);
  if (cookie !== undefined) headers.set("cookie", cookie);
  if (init.json !== undefined) headers.set("content-type", "application/json");
  const response = await miniflare.dispatchFetch(`${origin}${path}`, {
    body: init.json === undefined ? init.body : JSON.stringify(init.json),
    headers,
    method: init.method ?? "GET",
  });
  const text = await response.text();
  let body = text;
  try {
    body = text.length === 0 ? undefined : JSON.parse(text);
  } catch {
    // Non-JSON bodies (admin documents) stay as text.
  }
  return { body, response };
}

async function localD1Export() {
  const directory = join(state, "v3/d1");
  for (const path of await readdir(directory, { recursive: true })) {
    if (!path.endsWith(".sqlite")) continue;
    const database = new DatabaseSync(join(directory, path), { readOnly: true });
    try {
      if (database.prepare("select name from sqlite_schema where name = 'd1_migrations'").get())
        return populatedDump(database);
    } finally {
      database.close();
    }
  }
  throw new Error("The local D1 source is missing.");
}

async function checkManagedBackup() {
  const name = "lace-media";
  const account = "a".repeat(32);
  const databaseId = "12345678-1111-1111-1111-123456789abc";
  const stateDirectory = join(state, "runner");
  const archiveDirectory = join(state, "archives");
  const operatorEnv = join(state, "operator.env");
  await mkdir(stateDirectory, { mode: 0o700 });
  await mkdir(archiveDirectory, { mode: 0o700 });
  await writeFile(
    operatorEnv,
    [
      "CLOUDFLARE_ACCOUNT_ID=" + account,
      "CLOUDFLARE_API_TOKEN=fixture-d1",
      "LACE_D1_DATABASE_ID=" + databaseId,
      "LACE_WRANGLER_CONFIG=backup-target.jsonc",
      "LACE_R2_ACCESS_KEY_ID=fixture-r2",
      "LACE_R2_SECRET_ACCESS_KEY=fixture-r2-secret",
    ].join("\n"),
    { mode: 0o600 },
  );
  await writeFile(
    join(state, "backup-target.jsonc"),
    JSON.stringify({
      d1_databases: [{ binding: "DB", database_id: databaseId }],
      r2_buckets: [{ binding: "MEDIA", bucket_name: name }],
    }),
  );
  const db = await miniflare.getD1Database("DB");
  const bucket = await miniflare.getR2Bucket("MEDIA");
  const listed = await bucket.list();
  expect(listed.truncated).toBe(false);
  const originals = new Map();
  for (const { key } of listed.objects) {
    const object = await bucket.get(key);
    originals.set(key, {
      body: Buffer.from(await object.arrayBuffer()),
      headers: { "content-type": object.httpMetadata?.contentType ?? "application/octet-stream" },
    });
  }
  expect(originals.size).toBeGreaterThan(0);
  const storage = await controlledS3();
  storage.buckets.set(name, originals);
  const target = new URL(storage.endpoint);
  const originalRequest = https.request;
  const journal = await openRunnerJournal(stateDirectory);
  const signal = AbortSignal.timeout(45_000);
  let exportError = false;
  let exportCalls = 0;
  https.request = (options, callback) => {
    if ((options.hostname ?? options.host) !== account + ".r2.cloudflarestorage.com")
      throw new Error("Unexpected backup storage endpoint.");
    return http.request(
      {
        ...options,
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        agent: false,
      },
      callback,
    );
  };
  const api = (result) => Response.json({ success: true, result });
  const request = async (value, init) => {
    const url = new URL(value);
    if (url.origin === origin) return miniflare.dispatchFetch(url.href, init);
    if (url.origin === "https://download.lace.test") {
      expect(init.headers).toBeUndefined();
      return new Response(await localD1Export());
    }
    expect(url.origin).toBe("https://api.cloudflare.com");
    if (url.pathname.endsWith("/deployments"))
      return api({ deployments: [{ versions: [{ version_id: workerVersion, percentage: 100 }] }] });
    if (url.pathname.endsWith("/versions/" + workerVersion))
      return api({
        id: workerVersion,
        resources: {
          bindings: [
            { name: "DB", type: "d1", id: databaseId },
            { name: "MEDIA", type: "r2_bucket", bucket_name: name },
            {
              name: "BACKUP_COORDINATOR",
              type: "durable_object_namespace",
              class_name: "LaceBackupCoordinator",
            },
          ],
        },
      });
    expect(init.headers.authorization).toBe("Bearer fixture-d1");
    if (url.pathname.endsWith("/query")) {
      const { batch } = JSON.parse(init.body);
      return api(
        await db.batch(batch.map(({ sql, params = [] }) => db.prepare(sql).bind(...params))),
      );
    }
    expect(url.pathname.endsWith("/export")).toBe(true);
    exportCalls++;
    const blocked = await call("/api/v1/admin/backups/status");
    expect(blocked.response.status).toBe(503);
    expect(blocked.body.error.code).toBe("BACKUP_UNAVAILABLE");
    return api(
      exportError
        ? { status: "error", success: false }
        : {
            status: "complete",
            success: true,
            result: { signed_url: "https://download.lace.test/export" },
          },
    );
  };
  try {
    const config = {
      target: "cloudflare-remote",
      worker: "cms",
      origin,
      operatorEnv,
      stateDirectory,
      archiveDirectory,
      runnerSecret: backupSecret,
      workerReadToken: "fixture-workers-read",
      preflightSeconds: 10,
      drainSeconds: 10,
      captureSeconds: 30,
    };
    const runner = await createCloudflareRunner(config, journal, request);
    expect(await runner.available(signal)).toBe(true);
    await runner.control.heartbeat(true, signal);
    const submit = async (expectedLatestRunId) => {
      const backup = await call("/api/v1/admin/backups", {
        method: "POST",
        headers: { origin, "idempotency-key": randomUUID() },
        json: { expectedLatestRunId },
      });
      expect(backup.response.status).toBe(202);
      expect(await runNextBackup(config, journal, runner, signal)).toBe(true);
      return (await call("/api/v1/admin/backups/status")).body.latestRun;
    };
    const completed = await submit(null);
    expect(completed.phase).toBe("succeeded");
    const archive = join(archiveDirectory, completed.id);
    const manifest = JSON.parse(await readFile(join(archive, "manifest.json"), "utf8"));
    expect(manifest.totals.objects).toBe(originals.size);
    expect(await readFile(join(archive, manifest.database.file), "utf8")).toContain("'Smoke'");
    for (const { key, blob, sha256 } of manifest.objects) {
      const original = originals.get(key);
      expect(hash(original.body)).toBe(sha256);
      expect(await readFile(join(archive, "objects", blob))).toEqual(original.body);
    }
    exportError = true;
    const failed = await submit(completed.id);
    expect(failed).toMatchObject({
      phase: "failed",
      recoveryRequired: false,
      reason: "capture_failed",
    });
    expect(exportCalls).toBe(2);
    expect((await call("/health/ready")).body).toEqual({ status: "ready" });
    return failed;
  } finally {
    https.request = originalRequest;
    journal.close();
    await storage.close();
  }
}

beforeAll(async () => {
  built = await buildWorkerBundle({
    assets: {
      "assets/app.js": "console.log('lace admin');",
      "index.html": "<!doctype html><title>Lace admin</title>",
    },
  });
  state = await mkdtemp(join(tmpdir(), "lace-worker-smoke-"));
  // The same command operators run, with an isolated persisted state directory.
  await run(
    process.execPath,
    [
      join(repositoryRoot, "scripts", "cloudflare.mjs"),
      "migrate",
      "--local",
      "--persist-to",
      state,
    ],
    { cwd: repositoryRoot },
  );
  const prepared = await prepare();
  expect(prepared).toContain("Synchronization applied.");
  setupToken = prepared.trim().split("\n").at(-1);
  expect(setupToken).toMatch(/^[A-Za-z0-9_-]{40,}$/u);
  workerOptions = convertV4MiniflareOptions({
    assets: {
      binding: "ASSETS",
      directory: built.assetsDirectory,
      routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
    },
    bindings: {
      LACE_AUTH_SECRET: secret,
      LACE_DEPLOY_HOOK_URL: hook,
      LACE_EMAIL_FROM: "Lace Smoke <cms@lace.test>",
      LACE_EMAIL_PROVIDER: "resend",
      LACE_PUBLIC_BASE_URL: `${origin}/`,
      LACE_RESEND_API_KEY: "re_smoke_key",
      LACE_BACKUP_ENABLED: "true",
      LACE_BACKUP_RUNNER_SECRET: backupSecret,
      CF_VERSION_METADATA: { id: workerVersion },
    },
    durableObjects: {
      BACKUP_COORDINATOR: { className: "LaceBackupCoordinator", useSQLite: true },
    },
    compatibilityDate: built.config.compatibility_date,
    compatibilityFlags: built.config.compatibility_flags,
    d1Databases: { DB: built.config.d1_databases[0].database_id },
    modules: true,
    outboundService: async (request) => {
      if (new URL(request.url).hostname === "api.resend.com") {
        const body = await request.json();
        emailCalls.push({
          authorization: request.headers.get("authorization"),
          body,
          url: request.url,
        });
        // Invitations exercise the copy-once link fallback of an undelivered email.
        if (body.subject === "You are invited to Lace CMS")
          return Response.json({ message: "unavailable" }, { status: 503 });
        return Response.json({ id: "smoke-email-1" });
      }
      hookCalls.push({
        authorization: request.headers.get("authorization"),
        body: await request.text(),
        cookie: request.headers.get("cookie"),
        method: request.method,
        url: request.url,
      });
      return Response.json({
        errors: [],
        messages: [],
        result: { id: "smoke-dep-1" },
        success: true,
      });
    },
    r2Buckets: { MEDIA: "lace-media" },
    resourcePersistencePath: join(state, "v3"),
    script: built.bundle,
  });
  miniflare = new Miniflare(workerOptions);
}, 180_000);

afterAll(async () => {
  await miniflare?.dispose();
  await built?.dispose();
  if (state !== undefined) await rm(state, { force: true, recursive: true });
});

test("Worker bundle smoke: health, auth, R2 upload, publish, deploy hook, export, admin", async () => {
  expect((await call("/health/live")).body).toEqual({ status: "live" });
  expect((await call("/health/ready")).body).toEqual({ status: "ready" });

  for (let i = 0; i < 8; i += 1) {
    const state = await call("/api/v1/setup/state");
    expect(state.body).toEqual({ setupComplete: false });
    expect(state.response.headers.get("cache-control")).toBe("no-store");
  }
  const setup = await call("/api/v1/setup/admin", {
    json: { email: "admin@lace.test", password, token: setupToken },
    method: "POST",
  });
  expect(setup.response.status).toBe(201);
  expect((await call("/api/v1/setup/state")).body).toEqual({ setupComplete: true });
  const stale = await Promise.all(
    [1, 2].map(() =>
      call("/api/v1/setup/admin", {
        json: { email: "other@lace.test", password, token: setupToken },
        method: "POST",
      }),
    ),
  );
  expect(stale.map((result) => result.response.status)).toEqual([404, 404]);
  const session = await call("/api/auth/sign-in/email", {
    headers: { origin },
    json: { email: "admin@lace.test", password },
    method: "POST",
  });
  expect(session.response.status).toBe(200);
  cookie = session.response.headers.getSetCookie()[0].split(";")[0];

  const summary = await call("/api/v1/admin/session");
  expect(summary.response.status).toBe(200);
  expect(summary.body).toMatchObject({
    permissions: expect.arrayContaining(["content:publish", "settings:manage", "users:manage"]),
    user: { email: "admin@lace.test", role: "admin" },
  });
  expect((await call("/api/v1/admin/settings/status")).body.email).toEqual({
    from: "Lace Smoke <cms@lace.test>",
    provider: "resend",
  });
  const emailTest = await call("/api/v1/admin/settings/email-test", { json: {}, method: "POST" });
  expect(emailTest.body).toEqual({ status: "sent" });
  expect(emailCalls).toHaveLength(1);
  expect(emailCalls[0]).toMatchObject({
    authorization: "Bearer re_smoke_key",
    body: {
      from: "Lace Smoke <cms@lace.test>",
      subject: "Lace test email",
      to: ["admin@lace.test"],
    },
    url: "https://api.resend.com/emails",
  });

  const invited = await call("/api/v1/admin/invitations", {
    headers: { origin },
    json: { email: "invitee@lace.test", role: "editor" },
    method: "POST",
  });
  expect(invited.response.status).toBe(201);
  expect(invited.body).toMatchObject({
    delivery: { reason: "unavailable", status: "failed" },
    invitation: { email: "invitee@lace.test", role: "editor", state: "pending" },
  });
  expect(invited.body.link).toMatch(/^https:\/\/cms\.lace\.test\/admin\/accept-invite#token=/u);
  const inviteToken = invited.body.link.split("#token=")[1];
  const adminCookie = cookie;
  cookie = undefined;
  expect(
    (await call("/api/v1/invitations/inspect", { json: { token: inviteToken }, method: "POST" }))
      .body,
  ).toMatchObject({
    email: "invitee@lace.test",
    role: "editor",
  });
  const accepted = await call("/api/v1/invitations/accept", {
    json: { displayName: "Invitee", password, token: inviteToken },
    method: "POST",
  });
  expect(accepted.response.status).toBe(201);
  expect(accepted.body).toEqual({ email: "invitee@lace.test" });
  const invitee = await call("/api/auth/sign-in/email", {
    headers: { origin },
    json: { email: "invitee@lace.test", password },
    method: "POST",
  });
  expect(invitee.response.status).toBe(200);
  cookie = invitee.response.headers.getSetCookie()[0].split(";")[0];
  const sessions = await call("/api/v1/account/sessions");
  expect(sessions.response.status).toBe(200);
  expect(sessions.body.items).toEqual([expect.objectContaining({ current: true })]);
  expect(JSON.stringify(sessions.body)).not.toContain(cookie.split("=")[1]);
  cookie = undefined;
  const reset = await call("/api/v1/password-reset/request", {
    json: { email: "invitee@lace.test" },
    method: "POST",
  });
  expect(reset.response.status).toBe(202);
  const unknownReset = await call("/api/v1/password-reset/request", {
    json: { email: "nobody@lace.test" },
    method: "POST",
  });
  expect(unknownReset.response.status).toBe(202);
  cookie = adminCookie;
  expect(
    (
      await call("/api/v1/admin/users", {
        json: { email: "x@lace.test", password, role: "viewer" },
        method: "POST",
      })
    ).response.status,
  ).toBe(422);

  const form = new FormData();
  form.append("file", new Blob([png()], { type: "image/png" }), "cover.png");
  // Miniflare bundles its own fetch, so the multipart body is serialized up front.
  const multipart = new Request("http://multipart.invalid/", { body: form, method: "POST" });
  const uploaded = await call("/api/v1/admin/media", {
    body: await multipart.arrayBuffer(),
    headers: { "content-type": multipart.headers.get("content-type") },
    method: "POST",
  });
  expect(uploaded.response.status).toBe(201);
  expect(uploaded.body).toMatchObject({ height: 2, mimeType: "image/png", width: 3 });
  const bucket = await miniflare.getR2Bucket("MEDIA");
  expect(await bucket.head(`media/${uploaded.body.id}`)).not.toBeNull();

  const created = await call("/api/v1/admin/models/posts/entries", {
    json: { blocks: [], fields: { publishedAt: "2026-09-28" }, slug: "smoke", title: "Smoke" },
    method: "POST",
  });
  expect(created.response.status).toBe(201);
  const published = await call(`/api/v1/admin/entries/${created.body.id}/publish`, {
    json: { expectedRevision: 1 },
    method: "POST",
  });
  expect(published.response.status).toBe(200);

  // After the 5-second debounce, the scheduled handler (or the best-effort
  // post-commit pass) dispatches the build to the deploy hook exactly once.
  await new Promise((resolve) => setTimeout(resolve, 5_600));
  const worker = await miniflare.getWorker();
  await worker.scheduled({ cron: "* * * * *" });
  let build;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    build = (await call("/api/v1/admin/site-builds")).body.items[0];
    if (build !== undefined && !["pending", "running"].includes(build.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  expect(build).toMatchObject({ providerBuildId: "smoke-dep-1", status: "accepted" });
  await worker.scheduled({ cron: "* * * * *" });
  expect(hookCalls).toEqual([
    { authorization: null, body: "", cookie: null, method: "POST", url: hook },
  ]);

  const unauthenticatedExport = await miniflare.dispatchFetch(
    `${origin}/api/v1/public/build-export`,
  );
  expect(unauthenticatedExport.status).toBeGreaterThanOrEqual(401);
  expect(unauthenticatedExport.status).toBeLessThanOrEqual(403);
  const token = await call("/api/v1/admin/api-tokens", { json: { name: "smoke" }, method: "POST" });
  expect(token.response.status).toBe(201);
  const exported = await readCompleteBuildExport(
    (url, init) => miniflare.dispatchFetch(url, init),
    origin,
    token.body.token,
    { limit: 1 },
  );
  expect(exported.pages.length).toBeGreaterThanOrEqual(1);
  const exportBody = exported.export;
  expect(exportBody.version).toBeGreaterThanOrEqual(1);
  expect(exportBody.formatVersion).toBe(2);
  for (const source of [...exportBody.entries, ...exportBody.globals]) {
    expect(source.internalLinks).toEqual([]);
  }
  expect(exportBody.entries.map((entry) => entry.path)).toContain("/blog/smoke");

  const clientRoute = await call("/admin/content/posts");
  expect(clientRoute.response.status).toBe(200);
  expect(clientRoute.body).toContain("<title>Lace admin</title>");
  const script = await call("/admin/assets/app.js");
  expect(script.body).toBe("console.log('lace admin');");
  expect((await call("/admin/missing.js")).response.status).toBe(404);
  expect((await call("/api/v1/unknown")).body).toMatchObject({ error: { code: "NOT_FOUND" } });

  const latestRun = await checkManagedBackup();
  const resumed = await readCompleteBuildExport(
    (url, init) => miniflare.dispatchFetch(url, init),
    origin,
    token.body.token,
    { limit: 1 },
  );
  expect(resumed.export).toEqual(exportBody);
  await miniflare.dispose();
  miniflare = new Miniflare(workerOptions);
  expect((await call("/api/v1/admin/backups/status")).body.latestRun).toEqual(latestRun);

  // Setup is closed and state persists once the Worker releases the local database.
  await miniflare.dispose();
  miniflare = undefined;
  const rerun = await prepare();
  expect(rerun).toContain("No synchronization needed.");
  expect(rerun).toContain("First-admin setup is complete.");
}, 120_000);
