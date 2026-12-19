import {
  json,
  schedulePath,
  enabled,
  scheduleControl,
  createPost,
  reserve,
  cancel,
  inspect,
  paused,
} from "./support/scheduled-publication.mjs";
import release from "../release/alpha.json" with { type: "json" };
import { expect, test, vi } from "vitest";
import { openProductRuntime, password } from "./support/cross-runtime-fixture.mjs";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { apiJourney } from "../scripts/cross-runtime-api.mjs";
import { astroJourney } from "../scripts/cross-runtime-astro.mjs";
import { createServer } from "node:http";
import { createBuilderHandler } from "../apps/builder/dist/index.js";
import { node, cloudflare } from "./support/operational-platforms.mjs";
const { NodeBuilderSiteBuildTrigger } = node;
const { DeployHookSiteBuildTrigger, PagesDeploymentStatusReader } = cloudflare;

let evidenceDirectory = process.env.LACE_VERIFY_EVIDENCE;
if (!evidenceDirectory && process.env.LACE_VERIFY_PACKED_ROOT) {
  await mkdir(resolve(".lace-acceptance"), { recursive: true });
  evidenceDirectory = await mkdtemp(resolve(".lace-acceptance/verify-operations-packed-"));
}
const hash = (value) => createHash("sha256").update(value).digest("hex");

test("Operations rotated builder, hook and Pages credentials reject old values and recover", async () => {
  const oldSecret = "old-builder-local-secret-operations-long-enough";
  const replacement = "new-builder-local-secret-operations-long-enough";
  let handler = createBuilderHandler({
    secret: oldSecret,
    build: async () => ({ status: "succeeded" }),
  });
  const server = createServer((request, response) => handler(request, response));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    const baseUrl = new URL(`http://127.0.0.1:${server.address().port}/`);
    const build = { buildId: "rotation-operations", targetVersion: 5 };
    const old = new NodeBuilderSiteBuildTrigger({ baseUrl, secret: oldSecret });
    expect(await old.trigger(build)).toEqual({ status: "succeeded" });
    handler = createBuilderHandler({
      secret: replacement,
      build: async () => ({ status: "succeeded" }),
    });
    expect((await old.trigger(build)).status).toBe("failed");
    expect(
      await new NodeBuilderSiteBuildTrigger({ baseUrl, secret: replacement }).trigger(build),
    ).toEqual({ status: "succeeded" });
    let hook = "old-hook";
    const controlledHook = async (url) =>
      url.pathname.endsWith(hook)
        ? Response.json({ success: true, result: { id: "deployment-operations" } })
        : new Response(null, { status: 401 });
    const hookAdapter = (key) =>
      new DeployHookSiteBuildTrigger({
        url: new URL(`https://hooks.test/${key}`),
        fetch: controlledHook,
      });
    expect((await hookAdapter(hook).trigger(build)).status).toBe("accepted");
    hook = "replacement-hook";
    expect((await hookAdapter("old-hook").trigger(build)).status).toBe("failed");
    expect((await hookAdapter(hook).trigger(build)).status).toBe("accepted");
    let token = "old-pages-local-token";
    const controlledPages = async (_url, init) =>
      init.headers.authorization === `Bearer ${token}`
        ? Response.json({
            success: true,
            result: {
              id: "deployment-operations",
              latest_stage: { name: "deploy", status: "success" },
            },
          })
        : new Response(null, { status: 401 });
    const reader = (apiToken) =>
      new PagesDeploymentStatusReader({
        accountId: "a".repeat(32),
        projectName: "local-operations",
        apiToken,
        fetch: controlledPages,
      });
    expect((await reader(token).read("deployment-operations")).outcome).toBe("succeeded");
    token = "replacement-pages-local-token";
    expect((await reader("old-pages-local-token").read("deployment-operations")).outcome).not.toBe(
      "succeeded",
    );
    expect((await reader(token).read("deployment-operations")).outcome).toBe("succeeded");
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
});
const tables = [
  "content_models",
  "entry_publication_schedules",
  "content_entries",
  "content_snapshots",
  "content_blocks",
  "published_routes",
  "media",
  "content_media_references",
  "published_state",
  "user",
  "account",
  "installation_state",
];
async function rows(f, table) {
  const query = `select * from ${table}`;
  return f.kind === "node"
    ? f.runtime.database.connection.prepare(query).all()
    : (await f.runtime.settings.database.prepare(query).all()).results;
}
async function fingerprints(f) {
  const values = {};
  for (const table of tables) {
    const data = (await rows(f, table))
      .map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).sort())))
      .sort();
    values[table] = { count: data.length, hash: hash(JSON.stringify(data)) };
  }
  return values;
}
async function objectHashes(f) {
  const storage = f.runtime.deletionDispatcher.options.storage;
  const result = {};
  for (const item of await rows(f, "media")) {
    const body = await storage.get(item.storage_key);
    if (body === null) throw new Error("Restore verification: referenced object missing");
    const chunks = [];
    for await (const chunk of body) chunks.push(Buffer.from(chunk));
    result[item.id] = hash(Buffer.concat(chunks));
  }
  return result;
}
async function verifyObjects(f, expected) {
  const actual = await objectHashes(f);
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error("Restore verification: object hashes differ");
}

for (const kind of ["node", "worker"]) {
  test(`Operations ${kind}: publication request identifies the exact successful or failed build`, async () => {
    const requests = [];
    const dispatcher = [];
    const recordFailure = (entry) => {
      if (entry?.component === "site-build") dispatcher.push(entry);
    };
    const errors = vi.spyOn(console, "error").mockImplementation((line) => {
      if (typeof line === "string" && line.startsWith("{")) recordFailure(JSON.parse(line));
    });
    let fixture;
    let result = { status: "succeeded" };
    try {
      const f = (fixture = await openProductRuntime(kind, {
        logger: { log: (entry) => requests.push(entry) },
        operationalLogger: { error: recordFailure },
        buildTrigger: { trigger: async () => result },
      }));
      await f.dispatch();
      const cookie = f.cookies.admin;
      const evidence = [];
      const title = "private-operations-title-sentinel";
      const author = "private-operations-draft-sentinel";
      const key = "private-operations-key-sentinel";
      for (const status of ["succeeded", "failed"]) {
        result = status === "failed" ? { status, reason: "build_failed" } : { status };
        const created = await f.call("/api/v1/admin/models/posts/entries", {
          cookie,
          method: "POST",
          json: {
            slug: `correlation-${status}`,
            title,
            fields: { author, publishedAt: "2026-11-30" },
            blocks: [],
          },
        });
        expect(created.status).toBe(201);
        const entry = await created.json();
        const path = `/api/v1/admin/entries/${entry.id}/publish`;
        const published = await f.call(path, {
          cookie,
          method: "POST",
          headers: { "idempotency-key": key },
          json: { expectedRevision: entry.draft.revision },
        });
        expect(published.status).toBe(200);
        const body = await published.json();
        const targetVersion = await f.runtime.repository.publishedContentVersion();
        expect(body.build).toEqual({ status: "queued", targetVersion });
        const requestId = published.headers.get("x-request-id");
        expect(requestId).toBeTypeOf("string");
        const matching = requests.filter((record) => record.requestId === requestId);
        expect(matching).toHaveLength(1);
        const [request] = matching;
        expect(request).toEqual({
          requestId,
          actorId: entry.updatedBy.id,
          durationMs: expect.any(Number),
          method: "POST",
          path,
          status: 200,
          operation: "publish",
          mutationOutcome: "committed",
          entryId: entry.id,
          modelKey: entry.model.key,
          eventId: expect.any(String),
          targetVersion,
        });
        const buildPath = `/api/v1/admin/site-builds/${request.eventId}`;
        let build;
        for (let attempt = 0; attempt < 12; attempt++) {
          await f.dispatch();
          const detail = await f.call(buildPath, { cookie });
          expect(detail.status).toBe(200);
          build = await detail.json();
          if (build.status === status) break;
        }
        expect(build).toMatchObject({ status, id: request.eventId, targetVersion });
        const failure = dispatcher.find(({ buildId }) => buildId === build.id);
        if (status === "failed") {
          expect(build.error).toBe("build_failed");
          expect(failure).toEqual({
            component: "site-build",
            buildId: build.id,
            reason: build.error,
          });
        } else expect(failure).toBeUndefined();
        evidence.push({
          request,
          build: { id: build.id, status: build.status, targetVersion: build.targetVersion },
          ...(failure === undefined ? {} : { failure }),
        });
      }
      const captured = JSON.stringify({ requests, dispatcher });
      for (const sentinel of [title, author, key, password, ...Object.values(f.cookies)])
        expect(captured).not.toContain(sentinel);
      expect(evidence[0].build.id).not.toBe(evidence[1].build.id);
      if (evidenceDirectory)
        await writeFile(
          join(evidenceDirectory, `${kind}-publication-correlation.json`),
          JSON.stringify(evidence, null, 2) + "\n",
        );
    } finally {
      errors.mockRestore();
      await fixture?.close();
    }
  });

  test(`Operations ${kind}: health, migration failure, release identity and safe structured logs`, async () => {
    const logs = [];
    const f = await openProductRuntime(kind, { logger: { log: (entry) => logs.push(entry) } });
    try {
      const live = await f.call("/health/live");
      expect(live.status).toBe(200);
      expect(await live.json()).toEqual({ status: "live" });
      const ready = await f.call("/health/ready");
      expect(ready.status).toBe(200);
      expect(await ready.json()).toEqual({ status: "ready" });
      const status = await f.call("/api/v1/admin/settings/status", { cookie: f.cookies.admin });
      expect(await status.json()).toMatchObject({ engineVersion: release.version, ready: true });
      const record = logs.find((entry) => entry.requestId === status.headers.get("x-request-id"));
      expect(record).toMatchObject({
        method: "GET",
        path: "/api/v1/admin/settings/status",
        status: 200,
      });
      expect(record.actorId).toBeTruthy();
      expect(record.durationMs).toBeGreaterThanOrEqual(0);
      expect(JSON.stringify(logs)).not.toContain(f.cookies.admin);
      if (kind === "node")
        f.runtime.database.connection.prepare("delete from __drizzle_migrations").run();
      else await f.runtime.settings.database.prepare("delete from d1_migrations").run();
      const failed = await f.call("/health/ready");
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({ status: "not_ready" });
      expect((await f.call("/health/live")).status).toBe(200);
      if (kind === "node") f.runtime.database.connection.close();
      else await f.runtime.settings.database.prepare("drop table d1_migrations").run();
      expect((await f.call("/health/ready")).status).toBe(503);
      expect((await f.call("/health/live")).status).toBe(200);
    } finally {
      await f.close();
    }
  });
}

for (const kind of ["node", "worker"]) {
  test(`Operations ${kind}: coordinated restore, missing/corrupt media and credential rotation`, async () => {
    const root = await mkdtemp(join(tmpdir(), `lace-operations-drill-${kind}-`));
    const operational = [];
    const errors = vi.spyOn(console, "error").mockImplementation((entry) => {
      if (typeof entry === "string" && entry.startsWith("{")) operational.push(JSON.parse(entry));
    });
    const f = await openProductRuntime(kind, {
      operations: true,
      operationalLogger: { error: (entry) => operational.push(entry) },
    });
    let restored;
    try {
      const seed = await apiJourney(f);
      await f.settle();
      const failures = operational.filter((entry) => entry.component === "site-build");
      expect(failures.length).toBeGreaterThan(0);
      for (const entry of failures) {
        expect(entry).toEqual({
          component: "site-build",
          buildId: expect.any(String),
          reason: "build_failed",
        });
      }
      expect(JSON.stringify(operational)).not.toContain(seed.token);
      const metadata = await fingerprints(f);
      const objects = await objectHashes(f);
      const started = Date.now();
      const snapshotPoint = new Date().toISOString();
      const snapshot = join(root, "backup");
      await f.backup(snapshot);
      const durationMs = Date.now() - started;
      expect(await fingerprints(f)).toEqual(metadata);
      await verifyObjects(f, objects);
      for (const file of ["lace.config.ts", "package.json", "pnpm-lock.yaml"])
        expect(hash(await readFile(join(snapshot, "project", file)))).toBe(
          hash(await readFile(file)),
        );
      if (process.env.LACE_VERIFY_PACKED_ROOT)
        for (const file of [
          "lace.config.ts",
          "package.json",
          "pnpm-lock.yaml",
          ".lace/manifest.json",
        ])
          expect(hash(await readFile(join(snapshot, "consumer", file)))).toBe(
            hash(await readFile(join(process.env.LACE_VERIFY_PACKED_ROOT, file))),
          );
      // A new origin, SQLite/D1/R2 state and MinIO container keep restored work isolated.
      restored = await openProductRuntime(kind, {
        operations: true,
        backup: snapshot,
        authSecret: "isolated-restored-auth-secret-operations-long-enough",
      });
      expect(restored.origin).not.toBe(f.origin);
      expect(await fingerprints(restored)).toEqual(metadata);
      await verifyObjects(restored, objects);
      if (kind === "node") {
        expect(await restored.rotateStorageCredentials()).toEqual({
          oldDenied: true,
          newWorks: true,
        });
        await verifyObjects(restored, objects);
      }
      expect((await restored.call("/api/v1/setup/state")).status).toBe(200);
      const mediaResponse = await restored.call(`/api/v1/public/media/${seed.cover}`);
      expect(mediaResponse.status).toBe(200);
      expect(hash(Buffer.from(await mediaResponse.arrayBuffer()))).toBe(objects[seed.cover]);
      await astroJourney(restored, seed);
      const record = await restored.runtime.repository.loadMedia(seed.cover);
      const storage = restored.runtime.deletionDispatcher.options.storage;
      const originalBytes = [];
      for await (const chunk of await storage.get(record.storageKey))
        originalBytes.push(Buffer.from(chunk));
      await storage.delete(record.storageKey);
      await expect(verifyObjects(restored, objects)).rejects.toThrow("missing");
      await storage.put({
        key: record.storageKey,
        contentType: "image/png",
        body: [Buffer.from("corrupt")],
      });
      await expect(verifyObjects(restored, objects)).rejects.toThrow("hashes differ");
      await storage.put({ key: record.storageKey, contentType: "image/png", body: originalBytes });
      await verifyObjects(restored, objects);
      // Old browser signatures cannot authorize after a secret replacement.
      const staleCookie = restored.cookies.admin;
      await restored.restart({
        authSecret: "replacement-auth-secret-operations-long-enough-for-auth",
      });
      const staleSession = await restored.call("/api/v1/admin/settings/status", {
        cookie: staleCookie,
      });
      expect(staleSession.status).toBe(401);
      expect(await staleSession.json()).toMatchObject({
        error: { code: "AUTHENTICATION_REQUIRED" },
      });
      const cookie = await restored.login("admin");
      expect((await restored.call("/api/v1/admin/settings/status", { cookie })).status).toBe(200);
      const issued = await restored.call("/api/v1/admin/api-tokens", {
        cookie,
        method: "POST",
        json: { name: "operations-replacement" },
      });
      expect(issued.status).toBe(201);
      const replacement = await issued.json();
      const tokens = await (await restored.call("/api/v1/admin/api-tokens", { cookie })).json();
      const old = tokens.items.find((item) => item.name === "cross-runtime-build");
      expect(old).toBeDefined();
      expect(
        (await restored.call(`/api/v1/admin/api-tokens/${old.id}`, { cookie, method: "DELETE" }))
          .status,
      ).toBe(200);
      const revokedExport = await restored.call("/api/v1/public/build-export", {
        headers: { authorization: `Bearer ${seed.token}` },
      });
      expect(revokedExport.status).toBe(401);
      expect(await revokedExport.json()).toMatchObject({
        error: { code: "AUTHENTICATION_REQUIRED" },
      });
      expect(
        (
          await restored.call("/api/v1/public/build-export", {
            headers: { authorization: `Bearer ${replacement.token}` },
          })
        ).status,
      ).toBe(200);
      await astroJourney(restored, { ...seed, token: replacement.token });
      expect(await fingerprints(restored)).toEqual(metadata);
      // The original installation continues to authorize its own credentials and data.
      expect(
        (await f.call("/api/v1/admin/settings/status", { cookie: f.cookies.admin })).status,
      ).toBe(200);
      expect(
        (
          await f.call("/api/v1/public/build-export", {
            headers: { authorization: `Bearer ${seed.token}` },
          })
        ).status,
      ).toBe(200);
      expect(await fingerprints(f)).toEqual(metadata);
      await verifyObjects(f, objects);
      if (evidenceDirectory)
        await writeFile(
          join(evidenceDirectory, `${kind}-restore.json`),
          JSON.stringify(
            {
              kind,
              packedPlatformArtifacts: Boolean(process.env.LACE_VERIFY_PACKED_ROOT),
              consumerOwnershipCaptured: Boolean(process.env.LACE_VERIFY_PACKED_ROOT),
              simulatorVersion:
                kind === "worker"
                  ? JSON.parse(
                      await readFile(
                        "packages/platform-cloudflare/node_modules/miniflare/package.json",
                        "utf8",
                      ),
                    ).version
                  : undefined,
              snapshotPoint,
              durationMs,
              metadata,
              objects,
              restoredSignIn: true,
              staticRebuilds: 2,
              missingObjectRejected: true,
              corruptObjectRejected: true,
              authRotation: true,
              buildTokenRotation: true,
              originalResumed: true,
              scope:
                kind === "worker"
                  ? "local stopped Miniflare persistence snapshot only"
                  : "SQLite backup API and MinIO object API",
            },
            null,
            2,
          ) + "\n",
        );
    } finally {
      errors.mockRestore();
      if (restored) await restored.close();
      await f.close();
      await rm(root, { recursive: true, force: true });
    }
  });
}

// The operator stops new writers before making this check. A pause alone
// cannot establish whether a previous process still owns an unsettled write.
async function assertDrained(f) {
  await f.settle();
  if ((await inspect(f)).intake) throw new Error("Intake still enabled");
  if ((await rows(f, "entry_publication_schedules")).some((row) => row.lease_until !== null))
    throw new Error("Unsettled schedule claim");
  if ((await rows(f, "outbox_events")).some((row) => row.locked_at !== null))
    throw new Error("Unsettled dispatcher");
}
async function installation(f) {
  const status = await json(f, "settings/status");
  expect(status).toMatchObject({ engineVersion: release.version, ready: true });
  const admin = await f.call("/admin/schedule");
  expect(admin.status).toBe(200);
  return {
    engine: status.engineVersion,
    admin: hash(await admin.text()),
    ledger: await rows(f, f.kind === "node" ? "__drizzle_migrations" : "d1_migrations"),
  };
}

test.each(["node", "worker"])(
  "Operations %s: scheduled restore starts paused and reconciles overdue work",
  async (kind) => {
    const root = await mkdtemp(join(tmpdir(), "lace-restore-schedule-"));
    const control = scheduleControl();
    const options = { operations: true, ...control.options };
    let f, restored, rollback;
    try {
      f = await openProductRuntime(kind, options);
      const seed = await apiJourney(f);
      for (const [i, slug] of ["cancel", "keep", "terminal"].entries()) {
        const entry = await createPost(f, "Release " + slug, slug);
        await reserve(f, entry.id, control.now() + 60000 * (i + 1));
      }
      await cancel(f, (await inspect(f)).pending[2]);
      await f.settle();
      await f.restart({ scheduling: paused });
      const snapshot = join(root, "snapshot");
      const before = await inspect(f);
      expect(before.intake).toBe(false);
      expect(before.pending).toHaveLength(2);
      expect(before.results.map((item) => item.schedule.state)).toEqual(["cancelled"]);
      await assertDrained(f);
      const identity = await installation(f);
      const metadata = await fingerprints(f);
      const objects = await objectHashes(f);
      expect(objects[seed.cover]).toBeDefined();
      await f.backup(snapshot);
      control.advance(240000);
      restored = await openProductRuntime(kind, {
        ...options,
        backup: snapshot,
        schedule: paused,
        buildTrigger: { trigger: async () => ({ status: "succeeded" }) },
        authSecret: "isolated-schedule-recovery-secret-operations-long-enough",
      });
      expect(restored.origin).not.toBe(f.origin);
      await control.tick(restored);
      expect(await fingerprints(restored)).toEqual(metadata);
      await verifyObjects(restored, objects);
      expect(await inspect(restored)).toEqual(before);
      const [unwanted, wanted] = before.pending;
      const cancelled = await cancel(restored, unwanted);
      expect(cancelled.schedule).toMatchObject({ state: "cancelled", reason: "manual" });
      await restored.restart({ scheduling: { processing: true, intake: false } });
      if (kind === "worker")
        await control.deliver(restored, {
          version: 1,
          type: "publication-schedule",
          scheduleId: unwanted.schedule.scheduleId,
        });
      await control.tick(restored, [wanted.schedule.scheduleId]);
      await control.tick(restored);
      const after = await inspect(restored);
      expect(after.intake).toBe(false);
      expect(after.pending).toEqual([]);
      expect(after.results).toHaveLength(3);
      expect(after.results).toContainEqual(before.results[0]);
      expect(after.results).toContainEqual(
        expect.objectContaining({ schedule: cancelled.schedule }),
      );
      const published = after.results.find((item) => item.entryId === wanted.entryId);
      expect(published.schedule).toMatchObject({
        state: "published",
        revision: 1,
        targetVersion: 7,
      });
      expect(await restored.runtime.repository.publishedContentVersion()).toBe(7);
      await restored.dispatch();
      expect((await json(restored, "site-builds")).items).toContainEqual(
        expect.objectContaining({ targetVersion: 7, status: "succeeded" }),
      );
      const follow = await createPost(restored, "New admission", "new-admission");
      const attempt = () =>
        restored.call("/api/v1/admin/" + schedulePath(follow.id), {
          cookie: restored.cookies.admin,
          method: "PUT",
          headers: { "idempotency-key": crypto.randomUUID() },
          json: {
            expectedRevision: 1,
            expectedVersion: null,
            requestedAt: new Date(control.now() + 60000).toISOString(),
            acknowledgeLatest: true,
          },
        });
      expect((await attempt()).status).toBe(503);
      await restored.restart({ scheduling: enabled });
      expect((await attempt()).status).toBe(200);
      expect((await inspect(restored)).pending.map((item) => item.entryId)).toEqual([follow.id]);
      // Simulate interruption just after claim, with no other worker running.
      const [submitted] = (await inspect(restored)).pending;
      control.advance(60000);
      const claim = await restored.runtime.repository.publicationSchedules.claim(
        submitted.schedule.scheduleId,
        control.now(),
      );
      expect(claim).toBeTruthy();
      await restored.restart({ scheduling: paused });
      await expect(assertDrained(restored)).rejects.toThrow("Unsettled schedule claim");
      const observed = await inspect(restored);
      expect(observed.results).toEqual(after.results);
      expect(observed.pending).toEqual([submitted]);
      expect(await restored.runtime.repository.publishedContentVersion()).toBe(7);
      await cancel(restored, observed.pending[0]);
      await assertDrained(restored);
      expect((await inspect(restored)).pending).toEqual([]);
      await restored.close();
      // Reopen the unchanged pre-activation copy with its original runtime and
      // configuration, never point old code at the installation that just wrote v7.
      for (const file of ["lace.config.ts", "package.json", "pnpm-lock.yaml"]) {
        expect(hash(await readFile(join(snapshot, "project", file)))).toBe(
          hash(await readFile(file)),
        );
      }
      rollback = await openProductRuntime(kind, {
        ...options,
        backup: snapshot,
        schedule: paused,
        authSecret: "isolated-schedule-rollback-secret-operations-long-enough",
      });
      expect(await installation(rollback)).toEqual(identity);
      expect(await fingerprints(rollback)).toEqual(metadata);
      await verifyObjects(rollback, objects);
      await control.tick(rollback);
      expect(await inspect(rollback)).toEqual(before);
      await astroJourney(rollback, seed);
      expect(await inspect(f)).toEqual(before);
    } finally {
      await rollback?.close();
      await restored?.close();
      await f?.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);
