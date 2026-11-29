import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  cli,
  controlledS3,
  hash,
  makeDatabase,
  nodeSettings,
  original,
  originalHeaders,
  originalKey,
} from "./test-support/backup-fixture.ts";

let cwd;
let provider;
let archive;
let database;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "lace-capture-"));
  archive = join(cwd, "captured");
  database = join(cwd, "source.sqlite");
  provider = await controlledS3();
  provider.buckets.set(
    "source-media",
    new Map([
      [originalKey, { body: original, headers: originalHeaders }],
      ["media/other<&", { body: Buffer.from("other"), headers: {} }],
      ["media-thumbnails/thumb", { body: Buffer.from("omit me"), headers: {} }],
    ]),
  );
});
afterEach(async () => {
  await provider?.close();
  await rm(cwd, { recursive: true, force: true });
});

async function capture() {
  return cli(cwd, nodeSettings(provider.endpoint, "source-media", database), [
    "create",
    "--target",
    "node",
    "--output",
    archive,
    "--quiesced",
  ]);
}

test.each([hash(original), null])(
  "captures paginated objects and delivery metadata for known and legacy hashes",
  async (storedHash) => {
    makeDatabase(database, storedHash);
    const { exit, result, stderr } = await capture();
    expect(stderr).toBe("");
    expect(exit).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      code: "BACKUP_CREATED",
      operation: "backup create",
      phase: "created",
      data: { consistency: "operator-quiesced", totals: { objects: 2 } },
    });
    const manifest = JSON.parse(await readFile(join(archive, "manifest.json"), "utf8"));
    expect(manifest.catalog.count).toBe(2);
    expect(manifest.objects.map(({ key }) => key)).toEqual([originalKey, "media/other<&"]);
    const first = manifest.objects[0];
    expect(first).toMatchObject({
      key: originalKey,
      sha256: hash(original),
      size: original.length,
      metadata: {
        contentType: "image/png",
        contentLanguage: "en",
        contentEncoding: "identity",
        expires: "2037-01-01T00:00:00.000Z",
        contentDisposition: originalHeaders["content-disposition"],
        cacheControl: originalHeaders["cache-control"],
        user: { credit: "photographer" },
      },
    });
    expect(await readFile(join(archive, "objects", first.blob))).toEqual(original);
    expect(provider.calls.filter(({ search }) => search.includes("encoding-type"))).toHaveLength(3);
    expect(provider.calls.some(({ key }) => key.startsWith("media-thumbnails/"))).toBe(false);
  },
  20_000,
);

test.each(["missing", "changed", "truncated"])(
  "capture fails without publishing completion when an original is %s",
  async (kind) => {
    makeDatabase(database);
    const bucket = provider.buckets.get("source-media");
    if (kind === "missing") bucket.delete(originalKey);
    else
      bucket.set(originalKey, {
        body: kind === "changed" ? Buffer.alloc(original.length, 42) : Buffer.alloc(1),
        headers: originalHeaders,
      });
    const { exit, result, stderr } = await capture();
    expect(stderr).toBe("");
    expect(exit).toBe(6);
    expect(result).toMatchObject({
      ok: false,
      code: "OPERATION_FAILED",
      operation: "backup create",
      phase: "media",
      reason: "original-media-mismatch",
    });
    await expect(access(join(result.data.directory, "manifest.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  },
  20_000,
);

test("missing SQLite and S3 resources fail before reserving an output directory", async () => {
  expect((await capture()).result.reason).toBe("invalid-sqlite-source");
  await expect(access(archive)).rejects.toMatchObject({ code: "ENOENT" });
  makeDatabase(database);
  provider.buckets.delete("source-media");
  expect((await capture()).result.reason).toBe("bucket-list-failed");
  await expect(access(archive)).rejects.toMatchObject({ code: "ENOENT" });
}, 20_000);
