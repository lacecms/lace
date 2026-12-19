import { newPublicationSchedule, type StorePublicationSchedule } from "@lacecms/application";
import {
  entry,
  publish,
  save,
  registerContract,
  resolveRoute,
  seedModels,
  seedUser,
  type RepositoryContractCase,
  type RepositoryContractRuntime,
} from "../shared.js";
import { actorId, unixMilliseconds } from "@lacecms/domain";
import { beginPreview, openPreview, previewOutput } from "../preview/fixtures.js";
import { lifecycleState } from "./fixtures.js";
import { retain } from "./trash-fixture.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);

async function setup(runtime: RepositoryContractRuntime) {
  const h = await runtime.open({ resolveModel: resolveRoute });
  const kinds = ["home", "settings", "posts", "testimonials"] as const;
  await seedModels(h.sql, ...kinds);
  for (const key of kinds)
    await h.repository.create({
      entry: entry(key, key, { updatedAt: 1, ...(key === "posts" ? { slug: "post" } : {}) }),
      mediaReferences: [],
    });
  return h;
}

function appointment(
  entryId: string,
  id = entryId,
  expectedVersion: string | null = null,
): StorePublicationSchedule {
  return {
    entryId,
    scheduleId: id,
    version: "v-" + id,
    now: 10,
    requestedAt: 50,
    expectedVersion,
    command: {
      operation: "schedule",
      actorId: "admin-" + id,
      requestKey: "key-" + id,
      inputDigest: "digest-" + id,
    },
  };
}

contract(
  "publication schedule stores detached metadata for each active model kind",
  async (runtime, expect) => {
    const {
      repository: { publicationSchedules: schedules },
      sql,
      reopen,
    } = await setup(runtime);
    for (const key of ["home", "settings", "posts", "testimonials"]) {
      expect(await schedules.load(key)).toBeNull();
      const input = appointment(key);
      const expected = newPublicationSchedule(input);
      expect(await schedules.store(input)).toEqual({ kind: "stored", schedule: expected });
      const read = await schedules.load(key);
      expect(read).toEqual(expected);
      expect((await schedules.load(key))?.command).not.toBe(read?.command);
      expect(await reopen().publicationSchedules.load(key)).toEqual(expected);
    }
    await sql.run(
      "update entry_publication_schedules set attempts=2,lease_generation=3,lease_until=65,process_at=70,notify_at=80 where entry_id='home'",
    );
    expect(await reopen().publicationSchedules.load("home")).toEqual({
      ...newPublicationSchedule(appointment("home")),
      attempts: 2,
      leaseGeneration: 3,
      leaseUntil: 65,
      processAt: 70,
      notifyAt: 80,
    });
    await retain(sql, "posts");
    for (const key of ["missing", "posts"]) {
      expect(await schedules.load(key)).toBeNull();
      expect(await schedules.store(appointment(key, "new"))).toEqual({ kind: "conflict" });
      expect(await schedules.store(appointment(key, "replace", "v-" + key))).toEqual({
        kind: "conflict",
      });
    }
    expect(
      await sql.get("select version from entry_publication_schedules where entry_id='posts'"),
    ).toEqual({ version: "v-posts" });
  },
);

contract(
  "publication schedule admits exactly one creator and one replacement per observed version",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const a = h.repository.publicationSchedules;
    const b = h.reopen().publicationSchedules;
    expect(await a.store(appointment("home", "absent", "stale"))).toEqual({ kind: "conflict" });
    let version: string | null = null;
    for (const round of ["first", "second"]) {
      const inputs = [
        appointment("home", round + "-a", version),
        appointment("home", round + "-b", version),
      ] as const;
      const results = await Promise.all([a.store(inputs[0]), b.store(inputs[1])]);
      expect(results.map((r) => r.kind).sort()).toEqual(["conflict", "stored"]);
      const winner = newPublicationSchedule(inputs[results[0].kind === "stored" ? 0 : 1]);
      expect(await a.store(appointment("home", round + "-late", version))).toEqual({
        kind: "conflict",
      });
      expect(await b.store(appointment("home", winner.scheduleId + "-new", "stale"))).toEqual({
        kind: "conflict",
      });
      expect(
        await a.store({
          ...appointment("home", winner.scheduleId, winner.version),
          version: "different",
        }),
      ).toEqual({ kind: "conflict" });
      expect(await b.load("home")).toEqual(winner);
      version = winner.version;
    }
  },
);

contract(
  "publication schedule replacement clears a seeded outcome and all processing metadata",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const schedules = h.repository.publicationSchedules;
    await schedules.store(appointment("home"));
    await h.sql
      .run(`update entry_publication_schedules set state='published', process_at=null, notify_at=null,
    attempts=2, lease_generation=2, completed_at=70,updated_at=70,revision=3,target_version=7`);
    expect(await h.reopen().publicationSchedules.load("home")).toMatchObject({
      state: "published",
      revision: 3,
      targetVersion: 7,
      completedAt: 70,
    });
    const next = { ...appointment("home", "next", "v-home"), now: 80, requestedAt: 100 };
    expect(await schedules.store(next)).toEqual({
      kind: "stored",
      schedule: newPublicationSchedule(next),
    });
    expect(await h.reopen().publicationSchedules.load("home")).toEqual(
      newPublicationSchedule(next),
    );
    expect(await h.sql.all("select schedule_id from entry_publication_schedules")).toEqual([
      { schedule_id: "next" },
    ]);
  },
);

contract(
  "publication schedule discovery observes independent clocks, leases and indexed order without writes",
  async (runtime, expect) => {
    const { repository, reads, sql } = await setup(runtime);
    const schedules = repository.publicationSchedules;
    const ids = [
      "z",
      "b",
      "a",
      "process",
      "notify",
      "leased",
      "expired",
      "future",
      "done",
      "inactive",
    ];
    for (const id of ids) {
      await repository.create({
        entry: entry(id, "posts", { updatedAt: 1, slug: id }),
        mediaReferences: [],
      });
      await schedules.store(appointment(id));
    }
    await sql.run(`update entry_publication_schedules set
    process_at=case schedule_id when 'z' then 49 when 'notify' then 51 else 50 end,
    notify_at=case schedule_id when 'z' then 49 when 'process' then 51 else 50 end,
    requested_at=case schedule_id when 'future' then 51 when 'z' then 45 else 50 end,
    lease_until=case schedule_id when 'leased' then 51 when 'expired' then 50 end`);
    await sql.run(`update entry_publication_schedules set state='current',process_at=null,notify_at=null,
    completed_at=50,updated_at=50,revision=1 where schedule_id='done'`);
    await retain(sql, "inactive");
    const snapshot = () => sql.all("select * from entry_publication_schedules order by entry_id");
    const before = await snapshot();
    for (const clock of ["processing", "notification"] as const) {
      const eligible = clock === "processing" ? "process" : "notify";
      expect(await schedules.candidates(clock, 48, 10)).toEqual([]);
      expect(await schedules.candidates(clock, 49, 10)).toEqual(["z"]);
      expect(await schedules.candidates(clock, 50, 10)).toEqual([
        "z",
        "a",
        "b",
        "expired",
        eligible,
      ]);
      expect(await schedules.candidates(clock, 51, 10)).toEqual([
        "z",
        "a",
        "b",
        "expired",
        "future",
        "leased",
        eligible,
        eligible === "process" ? "notify" : "process",
      ]);
      reads.reset();
      for (let i = 0; i < 2; i++)
        expect(await schedules.candidates(clock, 50, 2)).toEqual(["z", "a"]);
      const queries = reads.snapshot();
      expect(queries.statements).toBe(2);
      const plan = JSON.stringify(
        await sql.all("explain query plan " + queries.sql[0], 50, 50, 50, 2),
      );
      expect(plan).toContain("schedule_" + clock + "_idx");
      expect(plan).not.toContain("TEMP B-TREE");
    }
    for (const [index, filter] of [
      ["schedule_requested_idx", "state='pending' order by requested_at,schedule_id"],
      [
        "schedule_completed_idx",
        "completed_at is not null order by completed_at desc,schedule_id desc",
      ],
    ] as const) {
      const plan = JSON.stringify(
        await sql.all(`explain query plan select s.entry_id from entry_publication_schedules s
      join content_entries e on e.id=s.entry_id where e.deleted_at is null and ${filter} limit 5`),
      );
      expect(plan).toContain(index);
      expect(plan).not.toContain("TEMP B-TREE");
    }
    expect(await snapshot()).toEqual(before);
    await sql.run(
      "update entry_publication_schedules set attempts=5,lease_generation=5 where schedule_id='expired'",
    );
    reads.reset();
    expect([...(await schedules.reserveNotifications(50))].sort()).toEqual([
      "a",
      "b",
      "expired",
      "z",
    ]);
    const queries = reads.snapshot();
    expect(queries.statements).toBe(1);
    const plan = JSON.stringify(
      await sql.all("explain query plan " + queries.sql[0], 60050, 50, 50, 50, 50),
    );
    expect(plan).toContain("schedule_notification_idx");
    expect(plan).not.toContain("TEMP B-TREE");
    expect(await schedules.reserveNotifications(50)).toEqual([]);
    expect(await schedules.recover("expired", 50)).toBe("failed");
    expect(await schedules.load("expired")).toMatchObject({
      attempts: 5,
      reason: "attempts_exhausted",
    });
  },
);

contract(
  "publication schedule rejects malformed rows, rolls back failures and cascades only physical deletion",
  async (runtime, expect) => {
    const {
      repository: { publicationSchedules: schedules },
      sql,
    } = await setup(runtime);
    for (const key of ["home", "settings", "posts", "testimonials"])
      await schedules.store(appointment(key));
    const rows = () => sql.all("select * from entry_publication_schedules order by entry_id");
    const pending = await rows();
    const finish = "process_at=null, notify_at=null, completed_at=60, updated_at=60";
    for (const invalid of [
      "version=''",
      "operation='cancel'",
      "request_key=' '",
      "actor_id='other'",
      "input_digest=''",
      "schedule_id='posts'",
      "lease_generation=-1",
      "attempts=0.25",
      "attempts=9007199254740992",
      "requested_at='tomorrow'",
      "notify_at=null",
      "process_at=null",
      "lease_until=-1",
      "revision=1",
      "completed_at=40",
      "state='invalid', " + finish,
      "state='published',revision=1, " + finish,
      "state='published',target_version=3,revision=1,lease_until=90, " + finish,
      "state='current',revision=1,target_version=2, " + finish,
      "state='failed',reason='private value', " + finish,
      "state='cancelled', " + finish,
    ]) {
      await expect(
        sql.run(`update entry_publication_schedules set ${invalid} where entry_id='home'`),
        invalid,
      ).rejects.toThrow();
    }
    await sql.run(
      "create trigger reject_schedule after update on entry_publication_schedules begin select raise(abort, 'injected schedule failure'); end",
    );
    await expect(
      schedules.store(appointment("home", "replacement", "v-home")),
    ).rejects.toMatchObject({
      code: "CONTENT_INVALID_STATE",
    });
    await sql.run("drop trigger reject_schedule");
    expect(await rows()).toEqual(pending);
    await sql.run(`update entry_publication_schedules set ${finish},state='cancelled',operation='cancel',actor_id='other',
    reason='manual',request_key='cancel-key',input_digest='cancel-digest' where entry_id='posts'`);
    expect(await schedules.load("posts")).toMatchObject({
      state: "cancelled",
      reason: "manual",
      schedulerId: "admin-posts",
      command: {
        operation: "cancel",
        actorId: "other",
        requestKey: "cancel-key",
        inputDigest: "cancel-digest",
      },
    });
    await sql.run(
      `update entry_publication_schedules set ${finish},state='failed',reason='invalid_draft' where entry_id='settings'`,
    );
    const failed = await schedules.load("settings");
    expect(failed).toMatchObject({ state: "failed", reason: "invalid_draft" });
    await sql.run(
      `update entry_publication_schedules set ${finish},state='current',revision=4 where entry_id='home'`,
    );
    expect(await schedules.load("home")).toMatchObject({
      state: "current",
      revision: 4,
      targetVersion: null,
    });
    await sql.run("delete from content_entries where id in ('posts','testimonials')");
    expect((await rows()).map((row) => row.entry_id)).toEqual(["home", "settings"]);
    expect(await schedules.load("settings")).toEqual(failed);
  },
);

contract(
  "publication schedule writes preserve live content, export, preview and outbox across draft edits",
  async (runtime, expect) => {
    const { repository, sql, target, reopen } = await openPreview(runtime);
    const schedules = repository.publicationSchedules;
    await repository.publish(publish(target.id, 1, 10));
    const { claim } = await beginPreview(repository, target, "ready");
    await repository.preview.claimPreview(claim);
    await repository.preview.finalizePreview({
      ...claim,
      output: previewOutput,
      now: unixMilliseconds(130),
      media: [],
    });
    const visible = async () => ({
      content: await lifecycleState(sql),
      public: await repository.loadPublic("/"),
      build: await repository.exportBuildContentPage({ limit: 10 }),
      version: await repository.publishedContentVersion(),
      preview: await repository.preview.readyPreview(claim.id, unixMilliseconds(155)),
      generations: await sql.all("select * from preview_generations"),
      previewTarget: await repository.preview.capturedPreviewTarget(claim.id),
      builds: await sql.all("select * from site_builds"),
    });
    const before = await visible();
    expect(before.preview).toEqual(previewOutput);
    expect(before.public).not.toBeNull();
    expect(before.version).toBe(1);
    expect(before.content.outbox_events).toHaveLength(1);
    for (const [id, version] of [
      ["first", null],
      ["second", "v-first"],
    ] as const) {
      const input = { ...appointment(target.id, id, version), now: 140, requestedAt: 200 };
      expect((await schedules.store(input)).kind).toBe("stored");
      expect(await visible()).toEqual(before);
    }
    const pending = await schedules.load(target.id);
    await repository.saveCompleteDraft(save(target.id, 1, 160));
    expect(await reopen().publicationSchedules.load(target.id)).toEqual(pending);
    expect(await repository.loadPublic("/")).toEqual(before.public);
    expect(await repository.exportBuildContentPage({ limit: 10 })).toEqual(before.build);
    await seedUser(sql, "admin-second", "Scheduler", "scheduler@lace.test", "admin");
    const lease = (await schedules.claim("second", 205))!;
    const saved = (await repository.load({ entryId: target.id }))!;
    expect(
      await schedules.publish(
        lease,
        {
          entry: saved,
          command: {
            ...publish(target.id, 2, 205),
            publishedBy: { id: actorId("admin-second"), role: "admin" },
          },
          structureHash: "structure",
          projectionHash: "projection",
        },
        { now: () => unixMilliseconds(205) },
      ),
    ).toBe("published");
    const receipt = await schedules.load(target.id);
    await repository.saveCompleteDraft(save(target.id, 2, 210));
    await repository.publish(publish(target.id, 3, 220));
    expect(await repository.publishedContentVersion()).toBe(3);
    expect(
      await sql.all("select id from content_snapshots where id=?", target.id + "-published-205"),
    ).toEqual([]);
    expect(await reopen().publicationSchedules.load(target.id)).toEqual(receipt);
    expect(receipt).toMatchObject({
      state: "published",
      completedAt: 205,
      revision: 2,
      targetVersion: 2,
    });
  },
);

contract(
  "schedule rotation reserves disjoint ordered sets without fencing claims or replacements",
  async (runtime, expect) => {
    const { repository, reopen } = await setup(runtime);
    const s = repository.publicationSchedules;
    for (const id of ["e", "b", "c", "d", "a"]) {
      await repository.create({
        entry: entry(id, "posts", { updatedAt: 1, slug: id }),
        mediaReferences: [],
      });
      await s.store(appointment(id));
    }
    const results = await Promise.all([
      s.reserveNotifications(50),
      reopen().publicationSchedules.reserveNotifications(50),
    ]);
    expect(results.map((ids) => [...ids].sort().join("")).sort()).toEqual(["abcd", "e"]);
    expect(await s.load("a")).toEqual({
      ...newPublicationSchedule(appointment("a")),
      notifyAt: 60050,
    });
    expect(await s.claim("a", 50)).toMatchObject({ attempts: 1 });
    expect((await s.store(appointment("b", "next", "v-b"))).kind).toBe("stored");
    expect(await s.claim("b", 50)).toBeNull();
    expect(await s.reserveNotifications(60049)).toEqual(["next"]);
    expect([...(await s.reserveNotifications(60050))].sort()).toEqual(["a", "c", "d", "e"]);
  },
);
