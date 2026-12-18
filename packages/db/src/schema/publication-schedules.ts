import { scheduleCancellationReasons, scheduleFailureReasons } from "@lacecms/application";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { contentEntries } from "./content.js";

function reasons(values: readonly string[]) {
  return sql.raw(values.map((value) => `'${value.replaceAll("'", "''")}'`).join(", "));
}

function safe(column: AnySQLiteColumn) {
  return sql`(typeof(${column}) = 'integer' and ${column} between 0 and 9007199254740991)`;
}

export const entryPublicationSchedules = sqliteTable(
  "entry_publication_schedules",
  {
    entryId: text("entry_id")
      .primaryKey()
      .references(() => contentEntries.id, { onDelete: "cascade" }),
    scheduleId: text("schedule_id").notNull(),
    version: text("version").notNull(),
    schedulerId: text("scheduler_id").notNull(),
    requestedAt: integer("requested_at").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    operation: text("operation").notNull(),
    actorId: text("actor_id").notNull(),
    requestKey: text("request_key").notNull(),
    inputDigest: text("input_digest").notNull(),
    state: text("state").notNull(),
    processAt: integer("process_at"),
    notifyAt: integer("notify_at"),
    attempts: integer("attempts").notNull().default(0),
    leaseGeneration: integer("lease_generation").notNull().default(0),
    leaseUntil: integer("lease_until"),
    completedAt: integer("completed_at"),
    revision: integer("revision"),
    targetVersion: integer("target_version"),
    reason: text("reason"),
  },
  (t) => [
    uniqueIndex("schedule_id_idx").on(t.scheduleId),
    index("schedule_processing_idx")
      .on(t.processAt, t.scheduleId)
      .where(sql`${t.state} = 'pending'`),
    index("schedule_notification_idx")
      .on(t.notifyAt, t.scheduleId)
      .where(sql`${t.state} = 'pending'`),
    index("schedule_requested_idx")
      .on(t.requestedAt, t.scheduleId)
      .where(sql`${t.state} = 'pending'`),
    // Scan backwards for newest results, with descending IDs for equal times.
    index("schedule_completed_idx")
      .on(t.completedAt, t.scheduleId)
      .where(sql`${t.completedAt} is not null`),
    check(
      "schedule_identity",
      sql.join(
        [
          t.entryId,
          t.scheduleId,
          t.version,
          t.schedulerId,
          t.actorId,
          t.requestKey,
          t.inputDigest,
        ].map((c) => sql`typeof(${c}) = 'text' and length(trim(${c})) > 0`),
        sql` and `,
      ),
    ),
    check(
      "schedule_command",
      sql`case when ${t.state} = 'cancelled' and ${t.reason} = 'manual'
    then ${t.operation} = 'cancel' else ${t.operation} = 'schedule' and ${t.actorId} = ${t.schedulerId} end`,
    ),
    check(
      "schedule_bounds",
      sql`${safe(t.requestedAt)} and ${safe(t.createdAt)} and ${safe(t.updatedAt)}
    and ${t.updatedAt} >= ${t.createdAt} and ${safe(t.attempts)} and ${safe(t.leaseGeneration)}`,
    ),
    check(
      "schedule_work",
      sql`case when ${t.state} = 'pending' then
    ${safe(t.processAt)} and ${safe(t.notifyAt)} and (${t.leaseUntil} is null or ${safe(t.leaseUntil)})
    and ${t.completedAt} is null
    else ${t.processAt} is null and ${t.notifyAt} is null and ${t.leaseUntil} is null
    and ${safe(t.completedAt)} and ${t.completedAt} between ${t.createdAt} and ${t.updatedAt} end`,
    ),
    check(
      "schedule_outcome",
      sql`case
    when ${t.state} = 'pending' then ${t.revision} is null and ${t.targetVersion} is null and ${t.reason} is null
    when ${t.state} in ('published','current') then ${t.reason} is null and ${t.completedAt} >= ${t.requestedAt}
      and ${safe(t.revision)} and ${t.revision} > 0
      and case when ${t.state} = 'published' then ${safe(t.targetVersion)} and ${t.targetVersion} > 0 else ${t.targetVersion} is null end
    when ${t.state} in ('failed','cancelled') then ${t.revision} is null and ${t.targetVersion} is null and ${t.reason} is not null
      and case when ${t.state} = 'failed' then ${t.reason} in (${reasons(scheduleFailureReasons)})
        else ${t.reason} in (${reasons(scheduleCancellationReasons)}) end
    else 0 end`,
    ),
  ],
);
