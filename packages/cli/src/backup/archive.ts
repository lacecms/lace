import { mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { safeParse } from "valibot";
import { BackupFailure } from "./failure.js";
import { manifestSchema, type Manifest } from "./manifest-schema.js";
import {
  canonicalJson,
  invalidArchive,
  openPrivateFile,
  privateDirectory,
  sha256,
  verifyPrivatePayload,
} from "./payload.js";
import type { ResourceIdentity } from "./target.js";

export async function canonicalDirectory(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    return join(await realpath(dirname(absolute)), basename(absolute));
  } catch {
    throw new BackupFailure(
      "archive-path-unavailable",
      "Select a backup path with an existing, accessible parent directory.",
    );
  }
}

export async function reserveArchive(path: string): Promise<void> {
  try {
    await mkdir(path, { mode: 0o700 });
  } catch {
    throw new BackupFailure(
      "backup-directory-unavailable",
      "Select a new backup directory in a writable location. Keep any existing directory.",
    );
  }
}

export function databaseFile(target: ResourceIdentity["kind"]): Manifest["database"]["file"] {
  return target === "node" ? "database.sqlite" : "database.sql";
}

export function payloadTotals(
  database: Manifest["database"],
  objects: Manifest["objects"],
): Manifest["totals"] {
  return {
    objects: objects.length,
    bytes: objects.reduce((sum, entry) => sum + entry.size, database.size),
  };
}

export function manifestDigest(manifest: Manifest): string {
  return sha256(canonicalJson(manifest));
}

export function targetConfirmation(
  backup: string,
  destination: ResourceIdentity,
  release: string,
): string {
  return sha256(canonicalJson({ backup, destination, release }));
}

function parseManifest(value: unknown): Manifest {
  const parsed = safeParse(manifestSchema, value);
  if (!parsed.success) throw invalidArchive();
  const manifest = parsed.output;
  const { database, objects, source, totals } = manifest;
  if (
    database.file !== databaseFile(source.kind) ||
    manifest.startedAt > manifest.completedAt ||
    (source.kind === "cloudflare-remote" &&
      source.bucket.accountId !== source.database.accountId) ||
    canonicalJson(totals) !== canonicalJson(payloadTotals(database, objects))
  )
    throw invalidArchive();
  const identities = new Set<string>();
  for (const item of objects) {
    if (item.blob !== sha256(item.key) || identities.has(item.blob)) throw invalidArchive();
    identities.add(item.blob);
  }
  return manifest;
}

async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function publishArchive(
  directory: string,
  manifest: Manifest,
  signal: AbortSignal,
): Promise<string> {
  parseManifest(manifest);
  await syncDirectory(join(directory, "objects"));
  const staged = join(directory, ".manifest.part");
  const file = await open(staged, "wx", 0o600);
  try {
    await file.writeFile(`${canonicalJson(manifest)}\n`, { signal });
    await file.sync();
  } finally {
    await file.close();
  }
  await syncDirectory(directory);
  signal.throwIfAborted();
  const completed = join(directory, "manifest.json");
  await rename(staged, completed);
  try {
    await syncDirectory(directory);
  } catch (error) {
    await unlink(completed);
    throw error;
  }
  return manifestDigest(manifest);
}

export async function readManifest(directory: string, signal: AbortSignal): Promise<Manifest> {
  try {
    await privateDirectory(directory);
    const file = await openPrivateFile(join(directory, "manifest.json"));
    try {
      return parseManifest(JSON.parse(await file.readFile({ encoding: "utf8", signal })));
    } finally {
      await file.close();
    }
  } catch {
    throw invalidArchive();
  }
}

export async function verifyArchive(
  directory: string,
  manifest: Manifest,
  signal: AbortSignal,
  stage?: string,
): Promise<void> {
  try {
    await privateDirectory(directory);
    const objects = join(directory, "objects");
    await privateDirectory(objects);
    if (stage !== undefined) await mkdir(join(stage, "objects"), { mode: 0o700 });
    await verifyPrivatePayload(
      join(directory, manifest.database.file),
      signal,
      manifest.database,
      stage === undefined ? undefined : join(stage, manifest.database.file),
    );
    for (const item of manifest.objects) {
      await verifyPrivatePayload(
        join(objects, item.blob),
        signal,
        item,
        stage === undefined ? undefined : join(stage, "objects", item.blob),
      );
    }
  } catch {
    throw invalidArchive();
  }
}
