import { sql } from "drizzle-orm";
import { check, integer, sqliteTable } from "drizzle-orm/sqlite-core";

/** Each membership transition advances this version. Moves also use it as their sequence. */
export const entryTrashState = sqliteTable(
  "entry_trash_state",
  {
    singletonKey: integer("singleton_key").primaryKey(),
    version: integer("version").notNull(),
  },
  (table) => [
    check("entry_trash_state_singleton_check", sql`${table.singletonKey} = 1`),
    check(
      "entry_trash_state_version_check",
      sql`typeof(${table.version}) = 'integer' and ${table.version} between 0 and 9007199254740991`,
    ),
  ],
);
