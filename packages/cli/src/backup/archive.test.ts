import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  manifestDigest,
  publishArchive,
  readManifest,
  reserveArchive,
  targetConfirmation,
  verifyArchive,
} from "./archive.js";
import type { Manifest } from "./manifest-schema.js";
import { sha256 } from "./payload.js";

const signal = new AbortController().signal;
let directory: string;
let fixture: Manifest;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "lace-archive-"));
  const key = "media/example/../original";
  fixture = {
    formatVersion: 1,
    completed: true,
    consistency: "operator-quiesced",
    startedAt: "2026-11-25T10:00:00.000Z",
    completedAt: "2026-11-25T10:01:00.000Z",
    release: "1.1.0",
    source: {
      kind: "node",
      database: join(directory, "source"),
      directoryId: { device: "42", inode: "7" },
      bucket: { endpoint: "http://silo:9000", name: "source-media" },
    },
    ledger: [{ createdAt: 1, hash: sha256("schema") }],
    catalog: { count: 1, sha256: sha256("record") },
    database: { file: "database.sqlite", size: 6, sha256: sha256("sqlite") },
    objects: [{ key, blob: sha256(key), size: 5, sha256: sha256("media"), metadata: { user: {} } }],
    totals: { objects: 1, bytes: 11 },
  };
  await mkdir(join(directory, "objects"), { mode: 0o700 });
  await writeFile(join(directory, fixture.database.file), "sqlite", { mode: 0o600 });
  await writeFile(join(directory, "objects", fixture.objects[0]!.blob), "media", { mode: 0o600 });
});
afterEach(async () => rm(directory, { recursive: true, force: true }));

test("exclusive reservation never changes an existing destination", async () => {
  const output = join(directory, "second");
  const results = await Promise.allSettled([reserveArchive(output), reserveArchive(output)]);
  expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  expect((await stat(output)).mode & 0o777).toBe(0o700);
  expect(await readFile(join(directory, "database.sqlite"), "utf8")).toBe("sqlite");
});

test("completion is atomically published only after staging and has stable fingerprints", async () => {
  await writeFile(join(directory, ".manifest.part"), "{", { mode: 0o600 });
  await expect(readManifest(directory, signal)).rejects.toMatchObject({ reason: "invalid-backup" });
  await expect(publishArchive(directory, fixture, signal)).rejects.toThrow();
  await expect(readManifest(directory, signal)).rejects.toMatchObject({ reason: "invalid-backup" });
  await rm(join(directory, ".manifest.part"));
  const digest = await publishArchive(directory, fixture, signal);
  const loaded = await readManifest(directory, signal);
  await verifyArchive(directory, loaded, signal);
  expect(loaded).toEqual(fixture);
  expect(digest).toBe(manifestDigest({ ...fixture, totals: { bytes: 11, objects: 1 } }));
  const source = fixture.source;
  if (source.kind !== "node") throw new Error("Unexpected fixture");
  const destination = { ...source, database: join(directory, "destination") };
  const fingerprint = targetConfirmation(digest, destination, "1.1.0");
  expect(fingerprint).toBe(targetConfirmation(manifestDigest(loaded), destination, "1.1.0"));
  expect(fingerprint).not.toBe(
    targetConfirmation(digest, { ...destination, database: "/elsewhere" }, "1.1.0"),
  );
  expect((await stat(join(directory, "manifest.json"))).mode & 0o777).toBe(0o600);
});

test.each(["database file", "blob filename", "duplicate object", "incomplete", "version"])(
  "malformed manifests cannot select a payload: %s",
  async (field) => {
    const input = structuredClone(fixture);
    const object = input.objects[0]!;
    const broken = {
      ...input,
      ...(field === "database file"
        ? { database: { ...input.database, file: "../database.sqlite" } }
        : {}),
      ...(field === "blob filename" ? { objects: [{ ...object, blob: sha256("wrong") }] } : {}),
      ...(field === "duplicate object"
        ? { objects: [object, object], totals: { objects: 2, bytes: 16 } }
        : {}),
      ...(field === "incomplete" ? { completed: false } : {}),
      ...(field === "version" ? { formatVersion: 2 } : {}),
    };
    await writeFile(join(directory, "manifest.json"), JSON.stringify(broken), { mode: 0o600 });
    await expect(readManifest(directory, signal)).rejects.toMatchObject({
      reason: "invalid-backup",
    });
  },
);

test.each(["symlink", "hardlink", "directory link", "public", "changed"])(
  "verification rejects unsafe payloads: %s",
  async (kind) => {
    const path = join(directory, "objects", fixture.objects[0]!.blob);
    const real = join(directory, "alternate");
    if (kind === "directory link") {
      await rename(join(directory, "objects"), real);
      await symlink(real, join(directory, "objects"));
    } else if (kind === "public") {
      await chmod(path, 0o644);
    } else if (kind === "changed") {
      await writeFile(path, "other");
    } else {
      await rename(path, real);
      await (kind === "symlink" ? symlink : link)(real, path);
    }
    await expect(verifyArchive(directory, fixture, signal)).rejects.toMatchObject({
      reason: "invalid-backup",
    });
  },
);
