export const appliedMigrationQuery =
  "select hash, created_at from __drizzle_migrations order by created_at asc";

/** Kept in lockstep with drizzle/meta/_journal.json by the migration inventory test. */
export const checkedInMigrations = Object.freeze([
  { createdAt: 1794149823599, name: "0000_baseline.sql" },
  { createdAt: 1794664775142, name: "0001_persistence_hygiene.sql" },
  { createdAt: 1794784462667, name: "0002_content_actor_profiles.sql" },
  { createdAt: 1794864311984, name: "0003_invitation_pagination.sql" },
  { createdAt: 1794935620563, name: "0004_protected_draft_preview.sql" },
  { createdAt: 1794936220439, name: "0005_preview_capture_fence.sql" },
  { createdAt: 1795303322861, name: "0006_entry_reference_purpose.sql" },
  { createdAt: 1795891922822, name: "0007_publication_groups.sql" },
  { createdAt: 1797175497879, name: "0008_entry_trash.sql" },
  { createdAt: 1797612650421, name: "0009_publication_schedules.sql" },
]);

export interface AppliedMigration {
  readonly createdAt: number;
  readonly hash: string;
}
