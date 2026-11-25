import { lstat } from "node:fs/promises";
import { basename, join } from "node:path";
import { manifestDigest, readManifest, targetConfirmation, verifyArchive } from "./archive.js";
import {
  inspectSQLite,
  selectedRelease,
  verifyDatabaseState,
  verifyReleaseLedger,
} from "./database.js";
import { BackupFailure } from "./failure.js";
import { BackupObjects } from "./objects.js";
import { canonicalJson, invalidArchive, openPrivateFile } from "./payload.js";
import type { BackupTarget, NodeIdentity, ResourceIdentity } from "./target.js";

const sqliteSuffixes = ["-wal", "-shm", "-journal"];

export function databaseIdentity(identity: ResourceIdentity) {
  return identity.kind === "node"
    ? { ...identity.directoryId, filename: basename(identity.database) }
    : identity.database;
}

function assertDifferentResources(source: ResourceIdentity, destination: ResourceIdentity): void {
  const sameDatabase =
    source.kind === "cloudflare-remote" && destination.kind === "cloudflare-remote"
      ? source.database.databaseId === destination.database.databaseId
      : canonicalJson(databaseIdentity(source)) === canonicalJson(databaseIdentity(destination));
  const sameBucket =
    source.kind === "node" && destination.kind === "node"
      ? source.bucket.name === destination.bucket.name
      : canonicalJson(source.bucket) === canonicalJson(destination.bucket);
  if (sameDatabase || sameBucket)
    throw new BackupFailure(
      "source-resource-selected",
      "Select a separate database and media bucket with fresh storage.",
    );
}

export async function assertAbsentSQLite(identity: NodeIdentity): Promise<void> {
  for (const suffix of ["", ...sqliteSuffixes]) {
    try {
      await lstat(identity.database + suffix);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    throw new BackupFailure(
      "sqlite-destination-exists",
      "Choose an absent SQLite file with no journal, WAL or shared-memory sidecars.",
    );
  }
}

async function assertStandaloneSQLite(path: string) {
  const file = await openPrivateFile(path);
  try {
    const header = Buffer.alloc(20);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    if (
      bytesRead !== 20 ||
      header.toString("ascii", 0, 16) !== "SQLite format 3\0" ||
      header[18] !== 1 ||
      header[19] !== 1
    )
      throw invalidArchive();
  } finally {
    await file.close();
  }
  for (const suffix of sqliteSuffixes) {
    try {
      await lstat(path + suffix);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    throw invalidArchive();
  }
}

export async function checkEmptyDatabase(target: BackupTarget): Promise<void> {
  if ("d1" in target) {
    const row = await target.d1
      .prepare(
        "select count(*) as application_objects from sqlite_schema where not (type = 'table' and name = '_cf_KV')",
      )
      .first<{ application_objects: number }>();
    if (row?.application_objects !== 0)
      throw new BackupFailure(
        "nonempty-or-unverified-d1",
        "Choose a separate D1 database with no application schema or data.",
      );
  } else {
    await assertAbsentSQLite(target.identity);
  }
}

export async function verifyRestoreInput(
  directory: string,
  destination: ResourceIdentity,
  signal: AbortSignal,
  confirmation?: string,
  staged?: string,
) {
  const manifest = await readManifest(directory, signal);
  const release = await selectedRelease();
  if (manifest.release !== release || manifest.source.kind !== destination.kind)
    throw new BackupFailure(
      "backup-runtime-or-release-mismatch",
      "Restore with the same runtime kind and Lace release as the backup.",
      "SCHEMA_UNSUPPORTED",
    );
  verifyReleaseLedger(manifest.ledger, destination.kind);
  assertDifferentResources(manifest.source, destination);
  if (destination.kind === "cloudflare-remote" && manifest.database.size > 5 * 1024 ** 3)
    throw new BackupFailure(
      "d1-import-size-limit",
      "Use the documented owner recovery procedure for exports over the D1 import size limit.",
    );
  const backup = manifestDigest(manifest);
  const confirmTarget = targetConfirmation(backup, destination, release);
  if (confirmation !== undefined && confirmation !== confirmTarget)
    throw new BackupFailure(
      "confirmation-mismatch",
      "Run a fresh read-only plan and use its confirmation fingerprint for this destination.",
    );
  await verifyArchive(directory, manifest, signal, staged);
  if (destination.kind === "node") {
    const path = join(staged ?? directory, manifest.database.file);
    await assertStandaloneSQLite(path);
    verifyDatabaseState(await inspectSQLite(path, signal), manifest);
  }
  return { backup, confirmTarget, release, manifest };
}

export async function planRestore(directory: string, target: BackupTarget, signal: AbortSignal) {
  const destination = target.identity;
  const { backup, confirmTarget, release } = await verifyRestoreInput(
    directory,
    destination,
    signal,
  );
  const storage = new BackupObjects(target, signal);
  try {
    await checkEmptyDatabase(target);
    await storage.verifyBucket("empty");
  } finally {
    storage.close();
  }
  return {
    backup,
    confirmTarget,
    release,
    destination,
    directory,
    checks: [
      "payload-digests",
      "release-ledger",
      "distinct-resources",
      "empty-database",
      "empty-bucket",
    ],
  };
}
