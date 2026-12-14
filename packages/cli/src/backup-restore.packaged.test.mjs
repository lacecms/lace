import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  cli,
  controlledS3,
  makeDatabase,
  nodeSettings,
  original,
  originalHeaders,
  originalKey,
  seedRetainedBackupDraft,
} from "./test-support/backup-fixture.ts";

let cwd;
let provider;
let archive;
let destination;
let intercept;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "lace-restore-"));
  archive = join(cwd, "archive");
  destination = join(cwd, "restored.sqlite");
  const source = join(cwd, "source.sqlite");
  provider = await controlledS3({ intercept: (request) => intercept?.(request) });
  provider.buckets.set(
    "source-media",
    new Map([[originalKey, { body: original, headers: originalHeaders }]]),
  );
  provider.buckets.set("target-media", new Map());
  makeDatabase(source);
  using sourceDatabase = new DatabaseSync(source);
  seedRetainedBackupDraft(sourceDatabase);
  const { exit, result } = await cli(cwd, nodeSettings(provider.endpoint, "source-media", source), [
    "create",
    "--target",
    "node",
    "--output",
    archive,
    "--quiesced",
  ]);
  expect(result).toMatchObject({ ok: true, code: "BACKUP_CREATED" });
  expect(exit).toBe(0);
});
afterEach(async () => {
  intercept = undefined;
  await provider?.close();
  await rm(cwd, { recursive: true, force: true });
});

function restore(args = [], path = destination, bucket = "target-media") {
  return cli(cwd, nodeSettings(provider.endpoint, bucket, path), [
    "restore",
    archive,
    "--target",
    "node",
    ...args,
  ]);
}

test("default restore is read-only and binds a stable fingerprint to the concrete destination", async () => {
  const before = await readdir(cwd);
  const result = (await restore()).result;
  expect(result).toMatchObject({
    ok: true,
    code: "RESTORE_PLANNED",
    phase: "planned",
    data: {
      destination: {
        database: expect.stringMatching(/\/restored\.sqlite$/u),
        bucket: { name: "target-media" },
      },
    },
  });
  expect(result.data.confirmTarget).toMatch(/^[a-f0-9]{64}$/u);
  expect((await restore()).result.data.confirmTarget).toBe(result.data.confirmTarget);
  expect(await readdir(cwd)).toEqual(before);
  expect(await readdir(archive)).toEqual(["database.sqlite", "manifest.json", "objects"]);
  expect(provider.calls.every(({ method }) => method === "GET")).toBe(true);
  expect(provider.buckets.get("target-media").size).toBe(0);
}, 20_000);

test.each(["", "-wal", "-shm", "-journal"])(
  "restore refuses existing destination file %s",
  async (suffix) => {
    await writeFile(destination + suffix, "existing state");
    const { result } = await restore();
    expect(result).toMatchObject({ ok: false, reason: "sqlite-destination-exists" });
    expect(await readFile(destination + suffix, "utf8")).toBe("existing state");
  },
  20_000,
);

test("restore refuses source and populated resources", async () => {
  expect((await restore([], join(cwd, "source.sqlite"))).result.reason).toBe(
    "source-resource-selected",
  );
  expect((await restore([], destination, "source-media")).result.reason).toBe(
    "source-resource-selected",
  );
  provider.buckets
    .get("target-media")
    .set("existing", { body: original, headers: originalHeaders });
  expect((await restore()).result.reason).toBe("nonempty-bucket");
  expect(provider.calls.every(({ method }) => method === "GET")).toBe(true);
  await expect(access(destination)).rejects.toMatchObject({ code: "ENOENT" });
}, 20_000);

test("changed archive bytes or destination reject the prior confirmation", async () => {
  const { data } = (await restore()).result;
  const args = ["--apply", "--confirm-target", data.confirmTarget];
  const other = join(cwd, "other");
  await mkdir(other);
  expect((await restore(args, join(other, "restored.sqlite"))).result.reason).toBe(
    "confirmation-mismatch",
  );
  const manifest = JSON.parse(await readFile(join(archive, "manifest.json"), "utf8"));
  await writeFile(
    join(archive, "objects", manifest.objects[0].blob),
    Buffer.alloc(original.length, 42),
  );
  expect((await restore(args)).result.reason).toBe("invalid-backup");
  expect(provider.calls.every(({ method }) => method === "GET")).toBe(true);
  await expect(access(destination)).rejects.toMatchObject({ code: "ENOENT" });
}, 20_000);

test("a different Lace release is refused before bucket inspection", async () => {
  const manifestPath = join(archive, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await writeFile(manifestPath, JSON.stringify({ ...manifest, release: "0.0.1" }));
  const calls = provider.calls.length;
  expect(await restore()).toMatchObject({
    exit: 5,
    result: { reason: "backup-runtime-or-release-mismatch" },
  });
  expect(provider.calls).toHaveLength(calls);
}, 20_000);

test("a backup for another runtime is refused before bucket inspection", async () => {
  const manifestPath = join(archive, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const accountId = "a".repeat(32);
  await writeFile(
    manifestPath,
    JSON.stringify({
      ...manifest,
      source: {
        kind: "cloudflare-remote",
        database: { accountId, databaseId: "12345678-abcd-1234-abcd-123456789abc" },
        bucket: { accountId, jurisdiction: "default", name: "source-media" },
      },
      database: { ...manifest.database, file: "database.sql" },
    }),
  );
  const calls = provider.calls.length;
  expect(await restore()).toMatchObject({
    exit: 5,
    result: { reason: "backup-runtime-or-release-mismatch" },
  });
  expect(provider.calls).toHaveLength(calls);
}, 20_000);

async function applyArgs(path = destination, bucket = "target-media") {
  const { result } = await restore([], path, bucket);
  expect(result.code).toBe("RESTORE_PLANNED");
  return ["--apply", "--confirm-target", result.data.confirmTarget];
}

test("apply restores and reads back the database, bytes and delivery metadata", async () => {
  const { result, exit, stderr } = await restore(await applyArgs());
  expect(stderr).toBe("");
  expect(exit).toBe(0);
  expect(result).toMatchObject({ ok: true, code: "RESTORE_VERIFIED", phase: "restored" });
  expect(await readFile(destination)).toEqual(await readFile(join(archive, "database.sqlite")));
  using restored = new DatabaseSync(destination, { readOnly: true });
  expect({
    ...restored
      .prepare(`select e.deleted_at, e.deleted_by, e.purge_at, e.trash_sequence,
      e.published_snapshot_id, s.id as snapshot_id, s.title, s.revision, r.media_id
      from content_entries e join content_snapshots s on s.id=e.draft_snapshot_id
      join content_media_references r on r.snapshot_id=s.id where e.id='retained'`)
      .get(),
  }).toEqual({
    deleted_at: 3,
    deleted_by: "former-editor",
    purge_at: 30,
    trash_sequence: 1,
    published_snapshot_id: null,
    snapshot_id: "retained-draft",
    title: "Saved article",
    revision: 2,
    media_id: "one",
  });
  expect(provider.buckets.get("target-media").get(originalKey)).toEqual({
    body: original,
    headers: originalHeaders,
  });
  expect(provider.buckets.get("source-media").get(originalKey).body).toEqual(original);
  expect(await readdir(join(cwd, ".lace", "backup-locks"))).toEqual([]);
  expect((await readdir(cwd)).filter((name) => name.startsWith(".lace-restore-"))).toEqual([]);
}, 20_000);

test.each(["upload", "readback", "sqlite appears"])(
  "a failure in %s preserves the target for inspection",
  async (failure) => {
    const args = await applyArgs();
    const sentinel = "raw-provider-secret-sentinel";
    intercept = async ({ bucket, method, response, key }) => {
      if (bucket !== "target-media" || key !== originalKey) return false;
      if (method === "PUT" && failure === "sqlite appears")
        await writeFile(destination, "unrelated file");
      if (
        (method === "PUT" && failure === "upload") ||
        (method === "GET" && failure === "readback")
      ) {
        response
          .writeHead(500)
          .end(`<Error><Code>InternalError</Code><Message>${sentinel}</Message></Error>`);
        return true;
      }
      return false;
    };
    const { exit, result, stdout, stderr } = await restore(args);
    expect(exit).toBe(6);
    expect(stdout + stderr).not.toContain(sentinel);
    expect(result).toMatchObject({
      ok: false,
      partial: true,
      phase: {
        upload: "media-upload",
        readback: "media-readback",
        "sqlite appears": "database-empty-check",
      }[failure],
      data: { affectedStores: ["media"] },
      nextAction: expect.stringContaining("fresh empty resources"),
    });
    if (failure === "sqlite appears")
      expect(await readFile(destination, "utf8")).toBe("unrelated file");
    else await expect(access(destination)).rejects.toMatchObject({ code: "ENOENT" });
    if (failure === "readback") {
      intercept = undefined;
      expect((await restore(args)).result.reason).toBe("nonempty-bucket");
    }
    expect(await readdir(join(cwd, ".lace", "backup-locks"))).toEqual([]);
  },
  20_000,
);

test.each(["database", "bucket"])(
  "overlapping applies sharing the %s cannot both write",
  async (shared) => {
    provider.buckets.set("other-media", new Map());
    const otherDatabase = shared === "database" ? destination : join(cwd, "other.sqlite");
    const otherBucket = shared === "bucket" ? "target-media" : "other-media";
    const [first, other] = await Promise.all([applyArgs(), applyArgs(otherDatabase, otherBucket)]);
    const { promise: uploading, resolve: started } = Promise.withResolvers();
    const { promise: resume, resolve: finish } = Promise.withResolvers();
    intercept = async ({ bucket, method }) => {
      if (bucket !== "target-media" || method !== "PUT") return false;
      started();
      await resume;
      return false;
    };
    const active = restore(first);
    try {
      const firstResult = await Promise.race([uploading, active]);
      expect(firstResult).toBeUndefined();
      const { exit, result } = await restore(other, otherDatabase, otherBucket);
      expect(exit).toBe(6);
      expect(result).toMatchObject({ reason: "restore-resource-locked", phase: "lock" });
      expect(provider.calls.filter(({ method }) => method === "PUT")).toHaveLength(1);
    } finally {
      finish();
      expect((await active).result.code).toBe("RESTORE_VERIFIED");
    }
  },
  20_000,
);
