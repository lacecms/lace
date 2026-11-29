import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  canonicalDirectory,
  databaseFile,
  payloadTotals,
  publishArchive,
  reserveArchive,
  verifyArchive,
} from "./archive.js";
import { assertSQLiteSource, captureDatabase, selectedRelease } from "./database.js";
import type { Manifest } from "./manifest-schema.js";
import { BackupObjects } from "./objects.js";
import { verifyPrivatePayload } from "./payload.js";
import type { BackupProgress } from "./progress.js";
import type { BackupTarget } from "./target.js";

export async function createBackup(
  output: string,
  target: BackupTarget,
  progress: BackupProgress,
  signal: AbortSignal,
  managedExport?: (path: string, signal: AbortSignal) => Promise<void>,
) {
  if (target.identity.kind === "node") {
    progress.phase = "database";
    await assertSQLiteSource(target.identity.database);
  }
  progress.phase = "media";
  const storage = new BackupObjects(target, signal);
  const startedAt = new Date().toISOString();
  try {
    await storage.verifyBucket("accessible");
    progress.phase = "archive";
    const directory = await canonicalDirectory(output);
    await reserveArchive(directory);
    progress.directory = directory;
    const objectsPath = join(directory, "objects");
    await mkdir(objectsPath, { mode: 0o700 });

    progress.phase = "database";
    const release = await selectedRelease();
    const file = databaseFile(target.identity.kind);
    const databasePath = join(directory, file);
    const { ledger, catalog } = await captureDatabase(target, databasePath, signal, managedExport);
    const database = { file, ...(await verifyPrivatePayload(databasePath, signal)) };

    progress.phase = "media";
    const objects = await storage.capture(objectsPath, catalog);
    progress.phase = "manifest";
    const manifest: Manifest = {
      formatVersion: 1,
      completed: true,
      consistency: "operator-quiesced",
      startedAt,
      completedAt: new Date().toISOString(),
      release,
      source: target.identity,
      ledger,
      catalog: catalog.fingerprint,
      database,
      objects,
      totals: payloadTotals(database, objects),
    };
    await verifyArchive(directory, manifest, signal);
    const backup = await publishArchive(directory, manifest, signal);
    return {
      directory,
      backup,
      release,
      source: manifest.source,
      consistency: manifest.consistency,
      startedAt,
      completedAt: manifest.completedAt,
      totals: manifest.totals,
      checks: ["database-ledger", "original-media", "payload-digests"],
    };
  } finally {
    storage.close();
  }
}
