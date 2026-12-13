import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { entryTrashReviews } from "./entry-trash-reviews.js";

export const entryTrashGroups = sqliteTable(
  "entry_trash_groups",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    // Keep an admitted review's evidence pinned until the group closes.
    reviewId: text("review_id").references(() => entryTrashReviews.id, { onDelete: "restrict" }),
    action: text("action", { enum: ["move", "restore", "purge", "empty"] }).notNull(),
    requestKey: text("request_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    total: integer("total").notNull(),
    graphRevision: integer("graph_revision"),
    sequenceCeiling: integer("sequence_ceiling"),
    sequenceCursor: integer("sequence_cursor").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    // As with publication groups, due_at fences leases and holds the next retry time.
    dueAt: integer("due_at").notNull(),
    generation: integer("generation").notNull().default(0),
    closedAt: integer("closed_at"),
    receiptJson: text("receipt_json"),
  },
  (table) => [
    uniqueIndex("entry_trash_groups_key_idx").on(table.actorId, table.requestKey),
    index("entry_trash_groups_review_idx").on(table.reviewId),
    index("entry_trash_groups_due_idx")
      .on(table.dueAt, table.id)
      .where(sql`${table.closedAt} is null`),
    index("entry_trash_groups_expiry_idx")
      .on(table.closedAt, table.id)
      .where(sql`${table.closedAt} is not null`),
    check(
      "entry_trash_groups_review_check",
      sql`(${table.closedAt} is null and ${table.reviewId} is not null)
        or (${table.closedAt} is not null and ${table.reviewId} is null)`,
    ),
    check(
      "entry_trash_groups_scope_check",
      sql`(${table.action} = 'move' and ${table.graphRevision} is not null and ${table.sequenceCeiling} is null
          and ${table.sequenceCursor} = 0 and ${table.total} between 1 and 100)
        or (${table.action} in ('restore','purge') and ${table.graphRevision} is null and ${table.sequenceCeiling} is null
          and ${table.sequenceCursor} = 0 and ${table.total} between 1 and 100)
        or (${table.action} = 'empty' and ${table.graphRevision} is null and ${table.sequenceCeiling} is not null
          and ${table.sequenceCursor} between 0 and ${table.sequenceCeiling} and ${table.total} > 0)`,
    ),
  ],
);

/** The group owns its results even after the subject entry or initiating actor is removed. */
export const entryTrashGroupItems = sqliteTable(
  "entry_trash_group_items",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => entryTrashGroups.id, { onDelete: "cascade" }),
    entryId: text("entry_id").notNull(),
    ordinal: integer("ordinal").notNull(),
    modelKey: text("model_key").notNull(),
    title: text("title").notNull(),
    revision: integer("revision").notNull(),
    moveSequence: integer("move_sequence"),
    state: text("state", { enum: ["pending", "moved", "restored", "purged", "skipped", "failed"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    reason: text("reason"),
    warningsJson: text("warnings_json"),
    removedPublicVersion: integer("removed_public_version"),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.entryId] }),
    uniqueIndex("entry_trash_group_items_order_idx").on(table.groupId, table.ordinal),
    index("entry_trash_group_items_work_idx").on(table.groupId, table.state, table.ordinal),
    check(
      "entry_trash_group_items_state_check",
      sql`${table.state} in ('pending','moved','restored','purged','skipped','failed')`,
    ),
    check("entry_trash_group_items_revision_check", sql`${table.revision} > 0`),
    check(
      "entry_trash_group_items_result_check",
      sql`(${table.reason} is not null) = (${table.state} = 'failed')
        and (${table.warningsJson} is null or ${table.state} = 'restored')
        and (${table.removedPublicVersion} is null or (${table.state} = 'moved' and ${table.removedPublicVersion} > 0))`,
    ),
  ],
);
