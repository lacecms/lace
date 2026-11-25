import { link, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inspectD1, inspectSQLite, verifyDatabaseState } from "./database.js";
import { BackupFailure } from "./failure.js";
import { BackupObjects } from "./objects.js";
import { canonicalJson } from "./payload.js";
import type { BackupProgress } from "./progress.js";
import { withRestoreLocks } from "./restore-lock.js";
import { checkEmptyDatabase, verifyRestoreInput } from "./restore-plan.js";
import type { BackupTarget } from "./target.js";
import { transferD1 } from "./wrangler.js";

async function publishSQLite(file: string, destination: string): Promise<void> {
  await link(file, destination);
  const directory = await open(dirname(destination), "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function applyRestore(
  directory: string,
  confirmation: string,
  target: BackupTarget,
  selectTarget: () => Promise<BackupTarget>,
  progress: BackupProgress,
  signal: AbortSignal,
) {
  const destination = target.identity;
  progress.destination = destination;
  progress.phase = "lock";
  return withRestoreLocks(process.cwd(), destination, async () => {
    progress.phase = "plan";
    const stagingParent = destination.kind === "node" ? dirname(destination.database) : tmpdir();
    const staged = await mkdtemp(join(stagingParent, ".lace-restore-"));
    try {
      const { manifest, backup, release } = await verifyRestoreInput(
        directory,
        destination,
        signal,
        confirmation,
        staged,
      );
      const selected = await selectTarget();
      if (canonicalJson(selected.identity) !== canonicalJson(destination))
        throw new BackupFailure(
          "destination-changed",
          "Run a fresh read-only plan and confirm the selected destination.",
        );
      const storage = new BackupObjects(selected, signal);
      try {
        await checkEmptyDatabase(selected);
        await storage.verifyBucket("empty");
        signal.throwIfAborted();

        const objects = join(staged, "objects");
        if (manifest.objects.length > 0) progress.affectedStores.push("media");
        for (const item of manifest.objects) {
          progress.phase = "media-upload";
          await storage.put(objects, item);
          progress.phase = "media-readback";
          await storage.verifyObject(item);
        }

        progress.phase = "database-empty-check";
        await checkEmptyDatabase(selected);
        signal.throwIfAborted();
        const database = join(staged, manifest.database.file);
        progress.phase = "database-write";
        progress.affectedStores.push("database");
        if ("d1" in selected) await transferD1(selected, database, "import", signal);
        else await publishSQLite(database, selected.identity.database);

        progress.phase = "database-readback";
        const restored =
          "d1" in selected
            ? await inspectD1(selected, signal)
            : await inspectSQLite(selected.identity.database, signal);
        verifyDatabaseState(restored, manifest);
        return {
          directory,
          backup,
          release,
          destination,
          checks: [
            "payload-digests",
            "release-ledger",
            "empty-destination",
            "media-readback",
            "database-readback",
          ],
        };
      } finally {
        storage.close();
      }
    } finally {
      await rm(staged, { recursive: true, force: true });
    }
  });
}
