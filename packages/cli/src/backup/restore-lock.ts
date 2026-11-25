import { lstat, mkdir, realpath, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { BackupFailure } from "./failure.js";
import { canonicalJson, privateDirectory, sha256 } from "./payload.js";
import { databaseIdentity } from "./restore-plan.js";
import type { ResourceIdentity } from "./target.js";

async function ensureDirectory(path: string) {
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  if (!(await lstat(path)).isDirectory()) throw new Error("Unsafe restore lock directory.");
}

export async function withRestoreLocks<T>(
  cwd: string,
  identity: ResourceIdentity,
  run: () => Promise<T>,
): Promise<T> {
  const workspace = join(await realpath(cwd), ".lace");
  const directory = join(workspace, "backup-locks");
  const keys = [
    `database-${sha256(canonicalJson(databaseIdentity(identity)))}`,
    `bucket-${sha256(canonicalJson(identity.bucket))}`,
  ];
  const held: string[] = [];
  try {
    try {
      await ensureDirectory(workspace);
      await ensureDirectory(directory);
      await privateDirectory(directory);
      for (const key of keys) {
        const lock = join(directory, key);
        await mkdir(lock, { mode: 0o700 });
        held.push(lock);
      }
    } catch {
      throw new BackupFailure(
        "restore-resource-locked",
        "Check exclusive access and .lace/backup-locks. Remove a stale empty lock only after confirming its restore process has ended.",
      );
    }
    return await run();
  } finally {
    await Promise.all(held.map((path) => rmdir(path)));
  }
}
