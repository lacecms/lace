import { admin, registerContract, type RepositoryContractCase } from "../shared.js";
import { second, setup } from "./schedule-fixture.js";
import { retain } from "./trash-fixture.js";
import { lifecycleState } from "./fixtures.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const pending = { view: "pending", limit: 10 } as const;
const results = { view: "results", limit: 10 } as const;

contract(
  "SP3 active reads include every kind and preserve leased and delayed work",
  async (runtime, expect) => {
    const { s, schedule, kinds, sql, manager } = await setup(runtime);
    expect(await s.readEntry("missing")).toBe("missing");
    for (const key of kinds) {
      expect(await s.readEntry(key)).toBeNull();
      await schedule(key);
    }
    const home = (await s.load("home"))!;
    const leased = await s.claim(home.scheduleId, 100);
    const deferred = await s.claim((await s.load("settings"))!.scheduleId, 100);
    await s.retry(deferred!, 101);
    const post = (await s.load("posts"))!;
    await manager().manage(second, {
      operation: "cancel",
      requestKey: "cancel",
      entryId: "posts",
      expectedVersion: post.version,
    });
    await sql.run(
      "update content_snapshots set title='Renamed' where id=(select draft_snapshot_id from content_entries where id='posts')",
    );
    await sql.run("delete from content_actor_profiles where actor_id=?", admin.id);
    const before = await lifecycleState(sql);
    const records = await sql.all("select * from entry_publication_schedules order by entry_id");
    const page = await s.list(pending);
    expect(page.items.map((row) => row.entryId).sort()).toEqual([
      "home",
      "settings",
      "testimonials",
    ]);
    expect(await s.readEntry("home")).toMatchObject({
      state: "pending",
      scheduleId: leased!.scheduleId,
    });
    const receipt = await s.readEntry("posts");
    expect(receipt).toMatchObject({
      state: "cancelled",
      reason: "manual",
      scheduler: { id: admin.id, displayName: "Unknown user" },
    });
    if (!receipt || receipt === "missing") throw Error("Missing receipt");
    expect((await s.list(results)).items).toEqual([
      {
        ...receipt,
        entryId: "posts",
        title: "Renamed",
        modelKey: "posts",
        modelLabel: expect.any(String),
      },
    ]);
    expect(await lifecycleState(sql)).toEqual(before);
    expect(await sql.all("select * from entry_publication_schedules order by entry_id")).toEqual(
      records,
    );
    await retain(sql, "posts");
    expect(await s.readEntry("posts")).toBe("missing");
    expect(await s.list(results)).toEqual({ items: [] });
  },
);

contract(
  "SP3 indexed tied pages check active boundaries and allow empty tails",
  async (runtime, expect) => {
    const { s, schedule, kinds, reads, sql, manager, request } = await setup(runtime);
    const appointments = [];
    for (const [index, id] of kinds.entries()) {
      const a = await schedule(id);
      // Reverse fixture order puts both collection entries first for the Trash checks.
      const scheduleId = String(index);
      await sql.run(
        "update entry_publication_schedules set schedule_id=? where entry_id=?",
        scheduleId,
        id,
      );
      appointments.push({ ...a, scheduleId });
    }
    const ids = appointments.map((a) => a.scheduleId).sort();
    async function traverse(
      query: typeof pending | typeof results,
      order: string[],
      index: string,
    ) {
      reads.reset();
      const first = await s.list({ ...query, limit: 1 });
      expect(reads.snapshot().statements).toBe(1);
      const plan = JSON.stringify(
        await sql.all("explain query plan " + reads.snapshot().sql[0], 2),
      );
      expect(plan).toContain(index);
      expect(plan).not.toContain("TEMP B-TREE");
      const after = first.nextCursor!;
      expect(after).toBeTruthy();
      reads.reset();
      const last = await s.list({ ...query, after, limit: 3 });
      expect(reads.snapshot().statements).toBe(1);
      expect(
        JSON.stringify(
          await sql.all(
            "explain query plan " + reads.snapshot().sql[0],
            query.view === "pending" ? 100 : 10,
            order[0],
            query.view === "pending" ? 100 : 10,
            order[0],
            4,
          ),
        ),
      ).toContain(index);
      expect([...first.items, ...last.items].map((x) => x.scheduleId)).toEqual(order);
      expect(last.nextCursor).toBeUndefined();
      await expect(
        s.list({ ...query, view: query.view === "pending" ? "results" : "pending", after }),
      ).rejects.toMatchObject({ issues: [{ path: ["after"] }] });
      return after;
    }
    const after = await traverse(pending, ids, "schedule_requested_idx");
    for (const a of appointments.sort((a, b) => (a.scheduleId < b.scheduleId ? 1 : -1))) {
      if (a.scheduleId === ids[0])
        expect(await s.list({ ...pending, after })).toEqual({ items: [] });
      await manager().manage(second, {
        operation: "cancel",
        expectedVersion: a.version,
        entryId: a.entryId,
        requestKey: "cancel",
      });
    }
    await expect(s.list({ ...pending, after })).rejects.toThrow();
    const cursor = await traverse(results, [...ids].reverse(), "schedule_completed_idx");
    const first = appointments[0]!;
    await manager().manage(admin, request(first.entryId, (await s.load(first.entryId))!.version));
    await expect(s.list({ ...results, after: cursor })).rejects.toThrow();
    const next = await s.list({ ...results, limit: 1 });
    await retain(sql, next.items[0]!.entryId);
    await expect(s.list({ ...results, after: next.nextCursor! })).rejects.toThrow();
    expect((await s.list({ ...results, limit: 2 })).items).toHaveLength(2);
  },
);
