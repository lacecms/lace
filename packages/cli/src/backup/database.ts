import {
  checkedInMigrations,
  expectedNodeMigrations,
  listAppliedMigrations,
  openReadOnlyNodeDatabase,
  openNodeDatabase,
} from "@lacecms/platform-node";
import { lstat, open, readFile } from "node:fs/promises";
import { missingLedger } from "../diagnostics/diagnostics.js";
import { catalogQuery, readCatalog, type MediaCatalog } from "./catalog.js";
import { BackupFailure } from "./failure.js";
import type { Ledger, Manifest } from "./manifest-schema.js";
import { canonicalJson } from "./payload.js";
import type { BackupTarget, ResourceIdentity } from "./target.js";
import { transferD1 } from "./wrangler.js";

export async function selectedRelease(): Promise<string> {
  const manifest = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { version: string };
  return manifest.version;
}

export function verifyReleaseLedger(ledger: Ledger, kind: ResourceIdentity["kind"]): void {
  const expected =
    kind === "node" ? expectedNodeMigrations() : checkedInMigrations.map(({ name }) => ({ name }));
  if (canonicalJson(ledger) !== canonicalJson(expected))
    throw new BackupFailure(
      "migration-ledger-mismatch",
      "Use the matching Lace release and verify its complete migration ledger before retrying.",
      "SCHEMA_UNSUPPORTED",
    );
}

interface DatabaseState {
  readonly ledger: Ledger;
  readonly catalog: MediaCatalog;
}

function nodeLedger(db: ReturnType<typeof openReadOnlyNodeDatabase>): Ledger {
  if (
    !db
      .prepare("select 1 from sqlite_schema where type = 'table' and name = '__drizzle_migrations'")
      .get()
  )
    return [];
  return [...listAppliedMigrations(db)];
}

export async function inspectSQLite(path: string, signal: AbortSignal): Promise<DatabaseState> {
  const db = openReadOnlyNodeDatabase(path);
  try {
    const ledger = nodeLedger(db);
    verifyReleaseLedger(ledger, "node");
    if (db.pragma("quick_check", { simple: true }) !== "ok")
      throw new BackupFailure(
        "sqlite-integrity",
        "Check the SQLite database's integrity and retry from an intact copy.",
      );
    const query = db.prepare<[string], Record<string, unknown>>(catalogQuery);
    const catalog = await readCatalog((after) => query.all(after), signal);
    return { ledger, catalog };
  } finally {
    db.close();
  }
}

export async function inspectD1(
  target: Extract<BackupTarget, { d1: unknown }>,
  signal: AbortSignal,
): Promise<DatabaseState> {
  let ledger: Ledger;
  try {
    const result = await target.d1
      .prepare("select name from d1_migrations order by id")
      .all<{ name: string }>();
    ledger = result.results.map(({ name }) => ({ name }));
  } catch (error) {
    if (!missingLedger(error)) throw error;
    ledger = [];
  }
  verifyReleaseLedger(ledger, "cloudflare-remote");
  const catalog = await readCatalog(
    async (after) => (await target.d1.prepare(catalogQuery).bind(after).all()).results,
    signal,
  );
  return { ledger, catalog };
}

export async function assertSQLiteSource(source: string): Promise<void> {
  const metadata = await lstat(source).catch(() => undefined);
  if (!metadata?.isFile())
    throw new BackupFailure(
      "invalid-sqlite-source",
      "Select an existing regular file-backed SQLite database.",
    );
}

async function snapshotSQLite(
  source: string,
  destination: string,
  signal: AbortSignal,
): Promise<void> {
  await assertSQLiteSource(source);
  const database = openReadOnlyNodeDatabase(source);
  try {
    verifyReleaseLedger(nodeLedger(database), "node");
    await (await open(destination, "wx", 0o600)).close();
    await database.backup(destination, {
      progress() {
        signal.throwIfAborted();
        return 100;
      },
    });
  } finally {
    database.close();
  }
  // Keep the archive standalone so preview can inspect it without opening a WAL.
  const { connection } = openNodeDatabase(destination);
  try {
    if (connection.pragma("journal_mode = DELETE", { simple: true }) !== "delete")
      throw new BackupFailure(
        "sqlite-journal-mode",
        "Retry the snapshot in a private local directory.",
      );
  } finally {
    connection.close();
  }
}

export async function captureDatabase(
  target: BackupTarget,
  path: string,
  signal: AbortSignal,
  managedExport?: (path: string, signal: AbortSignal) => Promise<void>,
): Promise<DatabaseState> {
  const state = "d1" in target ? await inspectD1(target, signal) : undefined;
  if ("d1" in target) {
    if (managedExport) await managedExport(path, signal);
    else await transferD1(target, path, "export", signal);
  } else await snapshotSQLite(target.identity.database, path, signal);
  const file = await open(path, "r+");
  try {
    if ((await file.stat()).size === 0)
      throw new BackupFailure(
        "empty-database-export",
        "Check the selected database and export tool before retrying.",
      );
    await file.sync();
  } finally {
    await file.close();
  }
  return state ?? inspectSQLite(path, signal);
}

export function verifyDatabaseState(state: DatabaseState, manifest: Manifest): void {
  if (
    canonicalJson(state.ledger) !== canonicalJson(manifest.ledger) ||
    canonicalJson(state.catalog.fingerprint) !== canonicalJson(manifest.catalog)
  )
    throw new BackupFailure(
      "database-readback-mismatch",
      "Inspect the database ledger and media catalog against the manifest.",
    );
}
