import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const entryTrashReviews = sqliteTable(
  "entry_trash_reviews",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    action: text("action", { enum: ["move", "restore", "purge", "empty"] }).notNull(),
    modelKey: text("model_key"),
    total: integer("total").notNull(),
    graphRevision: integer("graph_revision"),
    // At review time this version is also the ceiling for accepted Empty trash work.
    membershipVersion: integer("membership_version"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [
    index("entry_trash_reviews_expiry_idx").on(table.expiresAt, table.id),
    check("entry_trash_reviews_expiry_check", sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      "entry_trash_reviews_scope_check",
      sql`(${table.action} = 'move' and ${table.modelKey} is not null and ${table.graphRevision} is not null
          and ${table.membershipVersion} is null and ${table.total} between 1 and 100)
        or (${table.action} in ('restore','purge') and ${table.modelKey} is null and ${table.graphRevision} is null
          and ${table.membershipVersion} is null and ${table.total} between 1 and 100)
        or (${table.action} = 'empty' and ${table.modelKey} is null and ${table.graphRevision} is null
          and ${table.membershipVersion} is not null and ${table.total} >= 0)`,
    ),
  ],
);

export const entryTrashReviewItems = sqliteTable(
  "entry_trash_review_items",
  {
    reviewId: text("review_id")
      .notNull()
      .references(() => entryTrashReviews.id, { onDelete: "cascade" }),
    entryId: text("entry_id").notNull(),
    ordinal: integer("ordinal").notNull(),
    modelKey: text("model_key").notNull(),
    title: text("title").notNull(),
    revision: integer("revision").notNull(),
    publishedSnapshotId: text("published_snapshot_id"),
    impactJson: text("impact_json"),
  },
  (table) => [
    primaryKey({ columns: [table.reviewId, table.entryId] }),
    uniqueIndex("entry_trash_review_items_order_idx").on(table.reviewId, table.ordinal),
    check("entry_trash_review_items_revision_check", sql`${table.revision} > 0`),
  ],
);

/** Keep per-source witnesses in separate rows so large incoming sets can be read in pages. */
export const entryTrashReviewSources = sqliteTable(
  "entry_trash_review_sources",
  {
    reviewId: text("review_id").notNull(),
    targetEntryId: text("target_entry_id").notNull(),
    sourceEntryId: text("source_entry_id").notNull(),
    snapshotId: text("snapshot_id").notNull(),
    kind: text("kind", { enum: ["typed-reference", "url-link"] }).notNull(),
    phase: text("phase", { enum: ["draft", "published"] }).notNull(),
    locationsHash: text("locations_hash").notNull(),
    usageCount: integer("usage_count").notNull(),
    deliveredCount: integer("delivered_count").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.reviewId, table.targetEntryId, table.kind, table.sourceEntryId, table.phase],
    }),
    foreignKey({
      columns: [table.reviewId, table.targetEntryId],
      foreignColumns: [entryTrashReviewItems.reviewId, entryTrashReviewItems.entryId],
    }).onDelete("cascade"),
    check(
      "entry_trash_review_sources_kind_check",
      sql`${table.kind} in ('typed-reference','url-link')`,
    ),
    check("entry_trash_review_sources_phase_check", sql`${table.phase} in ('draft','published')`),
    check(
      "entry_trash_review_sources_counts_check",
      sql`${table.usageCount} > 0 and ${table.deliveredCount} between 0 and ${table.usageCount}`,
    ),
  ],
);
