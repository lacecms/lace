import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BackupFailure } from "./failure.js";

export interface RunnerJournal {
  read<T>(key: string): T | undefined;
  write(key: string, value: unknown): void;
  close(): void;
}

async function privateSqlite(file: string): Promise<DatabaseSync> {
  const handle = await open(
    file,
    constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile() || metadata.nlink !== 1 || (metadata.mode & 0o077) !== 0)
      throw new Error("Invalid runner state file.");
    return new DatabaseSync(file);
  } finally {
    await handle.close();
  }
}

export async function openRunnerJournal(directory: string): Promise<RunnerJournal> {
  const lock = await privateSqlite(join(directory, "runner-lock.sqlite"));
  try {
    lock.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE;");
  } catch {
    lock.close();
    throw new BackupFailure(
      "runner-lock-unavailable",
      "Check whether the installation already has a running backup supervisor.",
    );
  }
  let database: DatabaseSync;
  try {
    database = await privateSqlite(join(directory, "runner-journal.sqlite"));
    database.exec(
      "PRAGMA synchronous = FULL; CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    );
  } catch (error) {
    lock.close();
    throw error;
  }
  const read = database.prepare("SELECT value FROM state WHERE key = ?");
  const write = database.prepare(
    "INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  return {
    read: <T>(key: string) => {
      const data = read.get(key)?.value;
      return typeof data === "string" ? (JSON.parse(data) as T) : undefined;
    },
    write: (key, value) => {
      write.run(key, JSON.stringify(value));
    },
    close: () => {
      try {
        database.close();
      } finally {
        lock.close();
      }
    },
  };
}
