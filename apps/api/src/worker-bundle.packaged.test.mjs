import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { buildWorkerBundle } from "./test-support/worker-bundle-harness.ts";

const secret = "bundle-test-auth-secret-that-is-long-enough";
let built;
let bundle;
let config;

beforeAll(async () => {
  built = await buildWorkerBundle();
  ({ bundle, config } = built);
}, 120_000);

afterAll(async () => {
  await built?.dispose();
});

test("managed backup control remains available across a real SQLite Durable Object restart", async () => {
  const origin = "https://cms.lace.test";
  const runnerSecret = "r".repeat(43);
  const version = randomUUID();
  const make = () =>
    new Miniflare(
      convertV4MiniflareOptions({
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        modules: true,
        script: bundle,
        durableObjects: {
          BACKUP_COORDINATOR: { className: "LaceBackupCoordinator", useSQLite: true },
        },
        resourcePersistencePath: join(built.directory, "backup-coordinator"),
        bindings: {
          LACE_PUBLIC_BASE_URL: `${origin}/`,
          LACE_BACKUP_ENABLED: "true",
          LACE_BACKUP_RUNNER_SECRET: runnerSecret,
          CF_VERSION_METADATA: { id: version },
        },
      }),
    );
  let worker = make();
  const request = (action, credential = runnerSecret) =>
    worker.dispatchFetch(origin + "/_lace/backup-runner", {
      method: "POST",
      headers: { authorization: `Bearer ${credential}` },
      body: JSON.stringify(action),
    });
  const control = async (action) => {
    const response = await request(action);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.version).toBe(version);
    return body.result;
  };
  const direct = async (action) => {
    const namespace = await worker.getDurableObjectNamespace("BACKUP_COORDINATOR");
    const response = await namespace
      .get(namespace.idFromName(origin))
      .fetch("https://internal.example/", { method: "POST", body: JSON.stringify(action) });
    return response.json();
  };
  try {
    expect((await request({ kind: "latest" }, "a".repeat(43))).status).toBe(404);
    expect((await request({ kind: "admit", id: randomUUID() })).status).toBe(400);
    expect(await control({ kind: "heartbeat", ready: true })).toBe(true);
    const requestBackup = { actorId: "admin", idempotencyKey: "one", expectedLatestRunId: null };
    const [one, two] = await Promise.all([
      direct({ kind: "request", request: requestBackup }),
      direct({ kind: "request", request: requestBackup }),
    ]);
    expect(one).toEqual(two);
    const claim = { id: one.receipt.runId, generation: randomUUID() };
    const permit = randomUUID();
    expect(await direct({ kind: "admit", id: permit })).toBe(true);
    expect(await control({ kind: "transition", claim, change: { kind: "prepare" } })).toBe(true);
    expect(await control({ kind: "close", ...claim })).toBe(true);
    expect(await control({ kind: "drained", ...claim })).toBe(false);
    await worker.dispose();
    worker = make();
    expect(await direct({ kind: "admit", id: randomUUID() })).toBe(false);
    expect(await control({ kind: "drained", ...claim })).toBe(false);
    expect((await worker.dispatchFetch(origin + "/health/ready")).status).toBe(503);
    expect(await direct({ kind: "release", id: permit })).toBe(true);
    expect(await control({ kind: "drained", ...claim })).toBe(true);
    expect(await control({ kind: "transition", claim, change: { kind: "capture" } })).toBe(true);
    expect(await control({ kind: "open", ...claim, clearUnresolved: false })).toBe(false);
    expect(
      await control({
        kind: "transition",
        claim,
        change: { kind: "resume", capture: { capturedAt: Date.now() } },
      }),
    ).toBe(true);
    expect(await control({ kind: "open", ...claim, clearUnresolved: false })).toBe(true);
    expect(
      await control({ kind: "transition", claim, change: { kind: "finish", recovered: true } }),
    ).toBe(true);
    expect((await control({ kind: "latest" })).run.phase).toBe("succeeded");
  } finally {
    await worker.dispose();
  }
}, 45_000);

test("Worker configuration enables Better Auth compatibility and declares recovery bindings", () => {
  expect(config.compatibility_flags).toContain("nodejs_compat");
  expect(config.main).toBe("worker/index.ts");
  expect(config.d1_databases).toEqual([expect.objectContaining({ binding: "DB" })]);
  expect(config.r2_buckets).toEqual([expect.objectContaining({ binding: "MEDIA" })]);
  expect(config.assets).toMatchObject({ binding: "ASSETS", run_worker_first: true });
  expect(config.triggers.crons).toEqual(["* * * * *", "*/3 * * * *"]);
  expect(Object.keys(config.vars)).toEqual(["LACE_PUBLIC_BASE_URL"]);
});

test("Worker bundle contains no Node SQLite, S3, sharp, or filesystem module", () => {
  const bundledModules = [...bundle.matchAll(/^\/\/ (\S*node_modules\/\S+)$/gmu)].map(
    (match) => match[1],
  );
  expect(bundledModules.length).toBeGreaterThan(0);
  for (const path of bundledModules) {
    expect(path).not.toMatch(/node_modules\/(better-sqlite3|sharp|@aws-sdk\/[^/]+)\//u);
  }
  const specifiers = [
    ...bundle.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)"([^"]+)"/gu),
  ].map((match) => match[1]);
  for (const specifier of specifiers) {
    expect(specifier).not.toMatch(
      /^(node:)?(fs|fs\/promises)$|^better-sqlite3$|^sharp$|^@aws-sdk\//u,
    );
  }
  expect(bundle).not.toContain(secret);
});

test("bundled Worker serves health and Better Auth routes under workerd", async () => {
  const miniflare = new Miniflare(
    convertV4MiniflareOptions({
      bindings: {
        LACE_API_DOCS_ENABLED: "true",
        LACE_AUTH_SECRET: secret,
        LACE_PUBLIC_BASE_URL: "http://localhost:8787/",
      },
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      d1Databases: ["DB"],
      modules: true,
      r2Buckets: ["MEDIA"],
      script: bundle,
    }),
  );
  try {
    const docs = await miniflare.dispatchFetch("http://localhost:8787/api/docs");
    expect(docs.status).toBe(200);
    expect(await docs.text()).toContain("/api/v1/openapi.json");
    const live = await miniflare.dispatchFetch("http://localhost:8787/health/live");
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ status: "live" });
    const ready = await miniflare.dispatchFetch("http://localhost:8787/health/ready");
    expect(ready.status).toBe(503);
    expect(await ready.json()).toEqual({ status: "not_ready" });
    const session = await miniflare.dispatchFetch("http://localhost:8787/api/auth/get-session");
    expect(session.status).toBe(200);
    expect(await session.json()).toBeNull();
    const unknown = await miniflare.dispatchFetch("http://localhost:8787/api/v1/unknown");
    expect(unknown.status).toBe(404);
  } finally {
    await miniflare.dispose();
  }
}, 60_000);
