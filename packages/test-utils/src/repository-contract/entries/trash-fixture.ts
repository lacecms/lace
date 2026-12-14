import type { ContractSql } from "../shared.js";

/** Seeds the retained membership transition until the move command is implemented. */
export async function retain(
  sql: ContractSql,
  entryId: string,
  sequence = 1,
  options: { deletedAt?: number; deletedBy?: string; purgeAt?: number } = {},
) {
  await sql.run("update entry_trash_state set version=? where singleton_key=1", sequence);
  await sql.run(
    `update content_entries set deleted_at=?, deleted_by=?, purge_at=?, trash_sequence=?,
       published_snapshot_id=null where id=?`,
    options.deletedAt ?? 100,
    options.deletedBy ?? "admin",
    options.purgeAt ?? null,
    sequence,
    entryId,
  );
}
