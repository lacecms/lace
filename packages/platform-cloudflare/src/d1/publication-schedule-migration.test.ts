import { checkedInMigrations } from "@lacecms/db";
import { expect, test } from "vitest";
import { migrationStatements } from "../test-support/d1-test-harness.js";
import { legacyContent, openStore, work } from "../test-support/migration-store.js";

const migration = "0009_publication_schedules.sql";
const tables = [
  "content_entries",
  "content_models",
  "content_snapshots",
  "content_blocks",
  "content_media_references",
  "content_entry_link_references",
  "media",
  "published_routes",
  "published_state",
  "site_builds",
  "outbox_events",
  "publication_groups",
  "publication_group_items",
  "entry_trash_reviews",
  "entry_trash_groups",
];

for (const runtime of ["SQLite", "D1"] as const) {
  test.each(["fresh", "upgrade"])("%s publication schedule schema on " + runtime, async (mode) => {
    const { batch, rows, dispose } = await openStore(runtime);
    const priorData = () =>
      Promise.all(tables.map((table) => rows(`select * from ${table} order by rowid`)));
    const schedules = () => rows("select * from entry_publication_schedules order by entry_id");
    // Run each checked-in step with its ledger entry in the same transaction.
    async function apply(through: string) {
      const ledger = await rows("select name from fixture_migrations");
      const applied = [];
      for (const { name } of checkedInMigrations) {
        if (name > through || ledger.some((row) => row.name === name)) continue;
        const statements = await migrationStatements((file) => file === name);
        expect(statements.length).toBeGreaterThan(0);
        await batch([...statements, `insert into fixture_migrations values ('${name}')`]);
        applied.push(name);
      }
      return applied;
    }
    try {
      await batch(["create table fixture_migrations (name text primary key)"]);
      if (mode === "upgrade") {
        await apply("0008_entry_trash.sql");
        await batch([...legacyContent, ...work]);
        const before = await priorData();
        expect(await apply(migration)).toEqual([migration]);
        expect(await priorData()).toEqual(before);
      } else {
        expect(await apply(migration)).toHaveLength(10);
        await batch(legacyContent);
      }
      expect(await schedules()).toEqual([]);
      await batch([
        `insert into entry_publication_schedules
        (entry_id,schedule_id,version,scheduler_id,requested_at,created_at,updated_at,operation,actor_id,
        request_key,input_digest,state,process_at,notify_at,completed_at,revision,target_version)
        values ('draft','s1','v1','author',3,1,1,'schedule','author','k1','d1','pending',3,3,null,null,null),
        ('published','s2','v2','author',2,1,3,'schedule','author','k2','d2','published',null,null,3,3,7)`,
      ]);
      const seeded = await schedules();
      expect(seeded).toHaveLength(2);
      expect(await apply(migration)).toEqual([]);
      expect(await schedules()).toEqual(seeded);
      expect(await rows("pragma foreign_key_check")).toEqual([]);
      expect(
        JSON.stringify(
          await rows(
            "explain query plan select entry_id from entry_publication_schedules where schedule_id='s1'",
          ),
        ),
      ).toContain("schedule_id_idx");
    } finally {
      await dispose();
    }
  });
}
