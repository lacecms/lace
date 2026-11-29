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

export const publicationGroups = sqliteTable(
  "publication_groups",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    modelKey: text("model_key").notNull(),
    requestKey: text("request_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    createdAt: integer("created_at").notNull(),
    // The next claim may run after either a lease or a retry delay elapses.
    dueAt: integer("due_at").notNull(),
    generation: integer("generation").notNull().default(0),
    closedAt: integer("closed_at"),
    receipt: text("receipt_json"),
  },
  (t) => [
    uniqueIndex("publication_groups_key_idx").on(t.actorId, t.requestKey),
    index("publication_groups_due_idx")
      .on(t.dueAt, t.id)
      .where(sql`${t.closedAt} is null`),
    index("publication_groups_expiry_idx")
      .on(t.closedAt)
      .where(sql`${t.closedAt} is not null`),
  ],
);

export const publicationGroupItems = sqliteTable(
  "publication_group_items",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => publicationGroups.id, { onDelete: "cascade" }),
    entryId: text("entry_id").notNull(),
    ordinal: integer("ordinal").notNull(),
    label: text("label").notNull(),
    revision: integer("revision").notNull(),
    state: text("state").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    reason: text("reason"),
    fieldPath: text("field_path"),
    blocker: text("blocker"),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.entryId] }),
    uniqueIndex("publication_items_order_idx").on(t.groupId, t.ordinal),
    index("publication_items_work_idx").on(t.groupId, t.state, t.ordinal),
    check(
      "publication_item_state_check",
      sql`${t.state} in ('pending','published','current','failed')`,
    ),
    check("publication_item_revision_check", sql`${t.revision} > 0`),
  ],
);
