import { legacyContent, openStore, work } from "../test-support/migration-store.js";
import { expect, test } from "vitest";
import { migrationStatements } from "../test-support/d1-test-harness.js";

const trashMigration = "0008_entry_trash.sql";
const newTrashMetadata = {
  deleted_at: null,
  deleted_by: null,
  purge_at: null,
  trash_sequence: null,
};

const markDraftRetained = `update content_entries set deleted_at=10, deleted_by='admin', purge_at=30,
  trash_sequence=1 where id='draft'`;

test.each(["SQLite", "D1"] as const)(
  "%s preserves populated content upgrading to Trash",
  async (runtime) => {
    const { batch, rows, dispose } = await openStore(runtime);
    try {
      await batch(await migrationStatements((name) => name < trashMigration));
      await batch(legacyContent);
      const tables = [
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
      ];
      const before = await Promise.all(
        tables.map((table) => rows(`select * from ${table} order by rowid`)),
      );
      const active = "select * from content_entries order by id";
      const entries = await rows(active);

      await batch(await migrationStatements((name) => name === trashMigration));

      expect(await rows(active)).toEqual(
        entries.map((entry) => ({ ...entry, ...newTrashMetadata })),
      );
      expect(await rows("select * from content_entries where deleted_at is not null")).toEqual([]);
      expect(await rows("select * from entry_trash_state")).toEqual([
        { singleton_key: 1, version: 0 },
      ]);
      expect(
        await Promise.all(tables.map((table) => rows(`select * from ${table} order by rowid`))),
      ).toEqual(before);
      expect(await rows("pragma foreign_key_check")).toEqual([]);
    } finally {
      await dispose();
    }
  },
);

test.each(["SQLite", "D1"] as const)(
  "%s fresh Trash schema enforces durable membership and work",
  async (runtime) => {
    const { batch, rows, dispose } = await openStore(runtime);
    try {
      await batch(await migrationStatements());
      await batch(legacyContent);
      await batch(work);
      expect(await rows("select * from entry_trash_state")).toEqual([
        { singleton_key: 1, version: 0 },
      ]);
      for (const invalid of [
        "update entry_trash_state set version=-1",
        "insert into entry_trash_state values (2,1)",
        "update content_entries set deleted_at=10 where id='draft'",
        "update content_entries set deleted_by='admin' where id='draft'",
        "update content_entries set trash_sequence=1 where id='draft'",
        "update content_entries set purge_at=30 where id='draft'",
        markDraftRetained.replace("purge_at=30", "purge_at=10"),
        markDraftRetained.replace("id='draft'", "id='settings'"),
        markDraftRetained.replace("id='draft'", "id='published'"),
        markDraftRetained.replace("deleted_at=10", "deleted_at=10, draft_snapshot_id=null"),
        "update entry_trash_reviews set total=101",
        "update entry_trash_group_items set removed_public_version=8",
      ])
        await expect(batch([invalid]), invalid).rejects.toThrow(/check/iu);

      await expect(batch([work[3]!.replace("'group'", "'duplicate'")])).rejects.toThrow(/unique/iu);
      await expect(batch(["delete from entry_trash_reviews where id='review'"])).rejects.toThrow(
        /foreign key/iu,
      );

      // A failure in the result statement rolls back the preceding writes in either transaction.
      await expect(
        batch([
          "update entry_trash_state set version=1",
          markDraftRetained,
          "update entry_trash_group_items set state='failed' where group_id='group'",
        ]),
      ).rejects.toThrow(/check/iu);
      expect(await rows("select version from entry_trash_state")).toEqual([{ version: 0 }]);
      expect(await rows("select deleted_at from content_entries where id='draft'")).toEqual([
        { deleted_at: null },
      ]);
      expect(await rows("select state from entry_trash_group_items")).toEqual([
        { state: "pending" },
      ]);

      await batch([
        "update entry_trash_state set version=1",
        markDraftRetained,
        "update entry_trash_group_items set state='moved' where group_id='group'",
      ]);
      await expect(
        batch(["update content_entries set purge_at=9 where id='draft'"]),
      ).rejects.toThrow(/check/iu);
      await batch([
        "update entry_trash_groups set closed_at=12, review_id=null where id='group'",
        "delete from entry_trash_reviews where id='review'",
        "delete from content_entries where id='draft'",
        "delete from user where id='admin'",
      ]);
      expect(await rows("select id from content_snapshots where entry_id='draft'")).toEqual([]);
      expect(await rows("select id from media")).toEqual([{ id: "asset" }]);
      expect(await rows("select * from entry_trash_review_items")).toEqual([]);
      expect(await rows("select * from entry_trash_review_sources")).toEqual([]);
      expect(
        await rows(
          "select id, actor_id, closed_at from entry_trash_groups where request_key='request'",
        ),
      ).toEqual([{ id: "group", actor_id: "admin", closed_at: 12 }]);
      expect(await rows("select entry_id, state from entry_trash_group_items")).toEqual([
        { entry_id: "draft", state: "moved" },
      ]);
      await batch(["delete from entry_trash_groups where closed_at<=12"]);
      expect(await rows("select * from entry_trash_group_items")).toEqual([]);
      expect(await rows("pragma foreign_key_check")).toEqual([]);
    } finally {
      await dispose();
    }
  },
);

test.each(["SQLite", "D1"] as const)(
  "%s indexes Trash access and recovery queries",
  async (runtime) => {
    const { batch, rows, dispose } = await openStore(runtime);
    try {
      await batch(await migrationStatements());
      await batch(legacyContent);
      await batch(work);
      await batch([
        `with recursive numbers(n) as (values (1) union all select n+1 from numbers where n<100)
        insert into content_entries (id,model_key,created_by,created_at,updated_at)
        select 'post-'||n,'posts','admin',1,n from numbers`,
        `insert into content_snapshots (id,entry_id,revision,title,fields_json,schema_version,created_at,updated_at,updated_by)
        select id||'-draft',id,1,id,'{}',1,1,1,'admin' from content_entries where id like 'post-%'`,
        `update content_entries set draft_snapshot_id=id||'-draft' where id like 'post-%'`,
        `update content_entries set deleted_at=10, deleted_by='admin', trash_sequence=updated_at,
        purge_at=case when updated_at%2=0 then 30 end where id like 'post-%' and updated_at<=50`,
        "update entry_trash_state set version=50",
      ]);
      await expect(
        batch(["update content_entries set trash_sequence=2 where id='post-1'"]),
      ).rejects.toThrow(/unique/iu);
      for (const [name, query] of [
        [
          "content_entries_active_list_idx",
          "select id from content_entries where model_key='posts' and deleted_at is null order by updated_at desc,id desc limit 10",
        ],
        [
          "content_entries_trash_list_idx",
          "select id from content_entries where deleted_at is not null order by deleted_at desc,id desc limit 10",
        ],
        [
          "content_entries_trash_model_list_idx",
          "select id from content_entries where model_key='posts' and deleted_at is not null order by deleted_at desc,id desc limit 10",
        ],
        [
          "content_entries_trash_sequence_idx",
          "select id from content_entries where trash_sequence>1 and trash_sequence<=50 order by trash_sequence limit 10",
        ],
        [
          "content_entries_trash_due_idx",
          "select id from content_entries where deleted_at is not null and purge_at<=30 order by purge_at,id limit 10",
        ],
        [
          "entry_trash_reviews_expiry_idx",
          "select id from entry_trash_reviews where expires_at<=20 order by expires_at,id limit 10",
        ],
        [
          "entry_trash_groups_due_idx",
          "select id from entry_trash_groups where closed_at is null and due_at<=20 order by due_at,id limit 10",
        ],
        [
          "entry_trash_groups_expiry_idx",
          "select id from entry_trash_groups where closed_at<=20 order by closed_at,id limit 10",
        ],
        [
          "entry_trash_groups_key_idx",
          "select id from entry_trash_groups where actor_id='admin' and request_key='request'",
        ],
        [
          "entry_trash_group_items_work_idx",
          "select entry_id from entry_trash_group_items where group_id='group' and state='pending' order by ordinal limit 1",
        ],
      ]) {
        const plan = JSON.stringify(await rows(`explain query plan ${query}`));
        expect(plan, query).toContain(name);
        expect(plan, query).not.toContain("TEMP B-TREE");
      }
    } finally {
      await dispose();
    }
  },
);
