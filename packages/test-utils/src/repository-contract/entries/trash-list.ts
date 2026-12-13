import { opaqueCursor } from "@lacecms/application";
import { contentModelKey } from "@lacecms/domain";
import {
  entry,
  noModels,
  registerContract,
  resolveRoute,
  seedModels,
  seedUser,
  type RepositoryContractCase,
} from "../shared.js";
import { retain } from "./trash-fixture.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const posts = contentModelKey("posts");

contract(
  "lists Trash with literal search, stable keysets, and persisted labels",
  async (runtime, expect) => {
    const { repository: active, reopen, sql } = await runtime.open({ resolveModel: resolveRoute });
    const repository = reopen({ resolveModel: noModels });
    await seedModels(sql, "posts", "testimonials");
    await sql.run("update content_models set label = 'Articles' where key = 'posts'");
    await seedUser(sql, "admin", " Admin ", "admin@lace.test");
    await seedUser(sql, "removed", "Former account", "former@lace.test");

    for (const [id, model, title] of [
      ["active", "posts", "Report %_\\"],
      ["a", "posts", "Report %_\\"],
      ["b", "posts", "REPORT %_\\"],
      ["c", "testimonials", "Report %_\\"],
      ["d", "posts", "Report xyz"],
    ] as const) {
      await active.create({
        entry: entry(id, model, { title, updatedAt: 1 }),
        mediaReferences: [],
      });
    }
    await retain(sql, "a", 1, { deletedBy: "removed" });
    await retain(sql, "b", 2, { purgeAt: 120 });
    await retain(sql, "c", 3, { deletedAt: 110 });
    await retain(sql, "d", 4, { deletedAt: 90, deletedBy: "system:fixture" });
    await sql.run("update content_snapshots set revision=2 where id='b-draft'");
    await sql.run("delete from user where id = 'removed'");

    const query = { modelKey: posts, q: " report %_\\ ", limit: 1 } as const;
    const first = await repository.listTrash(query);
    expect(first).toMatchObject({
      total: 4,
      items: [
        {
          entryId: "b",
          modelKey: posts,
          modelLabel: "Articles",
          title: "REPORT %_\\",
          revision: 2,
          deletedAt: 100,
          purgeAt: 120,
          deletedBy: { id: "admin", displayName: "Admin" },
        },
      ],
    });
    expect(first.nextCursor).toBeDefined();
    const after = first.nextCursor!;
    for (const foreign of [
      { ...query, q: "xyz", after },
      { ...query, modelKey: contentModelKey("testimonials"), after },
      { ...query, after: opaqueCursor("invalid") },
    ]) {
      await expect(repository.listTrash(foreign)).rejects.toMatchObject({
        issues: [{ code: "invalid_value", path: ["cursor"] }],
      });
    }
    expect(await repository.listTrash({ ...query, q: "no match" })).toEqual({
      items: [],
      total: 4,
    });
    const unfiltered = await repository.listTrash({ limit: 10 });
    expect(unfiltered.items.map(({ entryId }) => entryId)).toEqual(["c", "b", "a", "d"]);
    expect(unfiltered.items.at(-1)?.deletedBy).toEqual({
      id: "system:fixture",
      displayName: "System",
    });

    // A removed anchor still supplies the exclusive deletion-time/ID boundary.
    await sql.run("delete from content_entries where id='b'");
    const second = await repository.listTrash({ ...query, limit: 2, after });
    expect(second).toEqual({
      total: 3,
      items: [
        {
          entryId: "a",
          modelKey: posts,
          modelLabel: "Articles",
          title: "Report %_\\",
          revision: 1,
          deletedAt: 100,
          purgeAt: null,
          deletedBy: { id: "removed", displayName: "Unknown user" },
        },
      ],
    });
  },
);

contract("uses the retained entry indexes for Trash page seeks", async (runtime, expect) => {
  const { repository, reads, sql } = await runtime.open({ resolveModel: noModels });
  await seedModels(sql, "posts", "testimonials");
  // Populate a mix of active and retained rows, including ties across models.
  await sql.run(`with recursive ids(n) as (values (1) union all select n+1 from ids where n<360)
    insert into content_entries(id, model_key, created_by, created_at, updated_at)
    select 'post-' || n, case when n%2=0 then 'posts' else 'testimonials' end, 'admin', 1, 1
      from ids`);
  await sql.run(`insert into content_snapshots
      (id, entry_id, title, fields_json, revision, schema_version, updated_by, created_at, updated_at)
    select id || '-draft', id, 'Draft', '{}', 1, 1, 'admin', 1, 1 from content_entries`);
  await sql.run(`update content_entries set draft_snapshot_id=id || '-draft',
      deleted_at=100+length(id), deleted_by='admin', trash_sequence=cast(substr(id,6) as integer)
      where cast(substr(id,6) as integer)%3=0`);
  for (const modelKey of [undefined, posts]) {
    const query = { limit: 2, ...(modelKey === undefined ? {} : { modelKey }) };
    const first = await repository.listTrash(query);
    expect(first.total).toBe(120);
    expect(first.nextCursor).toBeDefined();
    reads.reset();
    const second = await repository.listTrash({ ...query, after: first.nextCursor! });
    expect(second.items).toHaveLength(2);
    const {
      statements,
      sql: [pageSql],
      maxParameters,
    } = reads.snapshot();
    expect(statements).toBe(2);
    expect(maxParameters).toBe(modelKey === undefined ? 3 : 4);
    const anchor = first.items.at(-1)!;
    const args = [
      ...(modelKey === undefined ? [] : [modelKey]),
      anchor.deletedAt,
      anchor.entryId,
      3,
    ];
    const plan = await sql.all<{ detail: string }>(`explain query plan ${pageSql}`, ...args);
    const index =
      modelKey === undefined
        ? "content_entries_trash_list_idx"
        : "content_entries_trash_model_list_idx";
    expect(plan.map(({ detail }) => detail).join("\n")).toContain(`SEARCH e USING INDEX ${index}`);
    expect(plan.map(({ detail }) => detail).join("\n")).not.toContain("TEMP B-TREE");
  }
});
