import { second, setup, trashCase } from "./schedule-fixture.js";
import {
  EntryTrashUseCases,
  advancePublicationGroup,
  processPublicationSchedule,
} from "@lacecms/application";
import { encodeEntryLink } from "@lacecms/content";
import { actorId, contentEntryId, unixMilliseconds } from "@lacecms/domain";
import {
  admin,
  editor,
  entry,
  seedSessionActor,
  registerContract,
  save,
  publish,
  type RepositoryContractCase,
} from "../shared.js";
import { beginPreview } from "../preview/fixtures.js";
import { lifecycleState } from "./fixtures.js";
import { retain } from "./trash-fixture.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const clockAt = (value: number) => ({ now: () => unixMilliseconds(value) });

contract(
  "SP2 management validates all active kinds and keeps metadata private",
  async (runtime, expect) => {
    const { r, sql, kinds, schedule, manager, request, s } = await setup(runtime);
    await r.publish(publish("home", 1, 3));
    const before = await lifecycleState(sql);
    const output = await r.exportBuildContentPage({ limit: 10 });
    for (const key of kinds) expect(await s.load(key)).toBeNull();
    for (const key of kinds) expect((await schedule(key)).attempts).toBe(0);
    expect(await lifecycleState(sql)).toEqual(before);
    expect(await r.exportBuildContentPage({ limit: 10 })).toEqual(output);
    await retain(sql, "testimonials");
    for (const key of ["missing", "testimonials"])
      expect(await manager().manage(admin, request(key))).toEqual({ kind: "missing" });
    await sql.run("update user set disabled=1 where id='admin'");
    expect(await manager().manage(admin, request())).toEqual({ kind: "forbidden" });
  },
);

contract(
  "SP2 command races, replay, takeover, manual cancellation and rescheduling",
  async (runtime, expect) => {
    const { manager, request, s, reopen, at } = await setup(runtime);
    const a = manager(),
      b = manager(reopen().publicationSchedules);
    const input = request();
    const [first, again] = await Promise.all([a.manage(admin, input), b.manage(admin, input)]);
    expect(first.kind).toBe("accepted");
    expect(again).toEqual(first);
    const original = (await s.load("posts"))!;
    const race = await Promise.all([
      a.manage(second, request("posts", original.version)),
      b.manage(second, request("posts", original.version)),
    ]);
    expect(race.map((v) => v.kind).sort()).toEqual(["accepted", "conflict"]);
    const winner = (await s.load("posts"))!;
    expect(winner.schedulerId).toBe(second.id);
    expect(winner.scheduleId).not.toBe(original.scheduleId);
    const cancel = {
      operation: "cancel" as const,
      entryId: "posts",
      expectedVersion: winner.version,
      requestKey: "cancel",
    };
    const result = await a.manage(admin, cancel);
    expect(result).toMatchObject({
      kind: "accepted",
      schedule: {
        state: "cancelled",
        reason: "manual",
        schedulerId: second.id,
        command: { actorId: admin.id },
      },
    });
    expect(await b.manage(admin, cancel)).toEqual(result);
    expect(await b.manage(admin, input)).toEqual({ kind: "conflict" });
    const done = (await s.load("posts"))!;
    expect(
      await a.manage(admin, { ...request("posts", done.version), requestKey: "cancel" }),
    ).toEqual({ kind: "conflict" });
    const next = request("posts", done.version);
    const fresh = await a.manage(admin, next);
    expect(fresh).toMatchObject({
      kind: "accepted",
      schedule: { state: "pending", attempts: 0, completedAt: null },
    });
    at(101);
    expect(await b.manage(admin, next)).toEqual(fresh);
  },
);

contract(
  "SP2 admission rechecks observed revision and route without reserving it",
  async (runtime, expect) => {
    const { r, manager, request, s, content } = await setup(runtime);
    const old = await content.prepareScheduledPublication(admin, contentEntryId("posts"));
    if (old.kind !== "ready") throw Error("expected valid draft");
    await r.saveCompleteDraft(save("posts", 1, 15, { slug: "post", fields: { body: "new" } }));
    expect(
      await s.admit(
        {
          entryId: "posts",
          scheduleId: "stale",
          version: "stale",
          expectedVersion: null,
          requestedAt: 100,
          now: 20,
          command: {
            operation: "schedule",
            actorId: admin.id,
            requestKey: "key",
            inputDigest: "digest",
          },
        },
        old.prepared,
      ),
    ).toEqual({ kind: "conflict" });
    const accepted = await manager().manage(admin, request("posts", null, 2));
    if (accepted.kind !== "accepted") throw Error("expected admission");
    await r.create({
      entry: entry("other", "posts", { updatedAt: 20, slug: "post" }),
      mediaReferences: [],
    });
    await r.publish(publish("other", 1, 25));
    expect(await manager().manage(admin, request("posts", accepted.schedule.version, 2))).toEqual({
      kind: "invalid",
      reason: "route_conflict",
    });
    expect(await s.load("posts")).toEqual(accepted.schedule);
  },
);

contract(
  "SP2 due claim is exclusive through expiry and independent of notification",
  async (runtime, expect) => {
    const { schedule, s, reopen, sql } = await setup(runtime);
    const { scheduleId } = await schedule();
    const peer = reopen().publicationSchedules;
    await sql.run(
      "update entry_publication_schedules set notify_at=900000 where schedule_id=?",
      scheduleId,
    );
    expect(await s.claim(scheduleId, 99)).toBeNull();
    const race = await Promise.all([s.claim(scheduleId, 100), peer.claim(scheduleId, 100)]);
    expect(race.filter(Boolean)).toHaveLength(1);
    expect(race.find(Boolean)).toMatchObject({
      attempts: 1,
      leaseGeneration: 1,
      leaseUntil: 60100,
      notifyAt: 900000,
    });
    expect(await s.claim(scheduleId, 60099)).toBeNull();
    expect(await peer.claim(scheduleId, 60100)).toMatchObject({
      attempts: 2,
      leaseGeneration: 2,
      leaseUntil: 120100,
    });
    await sql.run("update entry_publication_schedules set process_at=130000");
    expect(await peer.claim(scheduleId, 129999)).toBeNull();
    expect(await s.claim(scheduleId, 130000)).toMatchObject({ attempts: 3 });
    await retain(sql, "posts");
    expect(await peer.claim(scheduleId, 200000)).toBeNull();
  },
);

contract(
  "SP2 retries back off and settle an interrupted fifth claim once",
  async (runtime, expect) => {
    const { s, schedule, reopen } = await setup(runtime);
    const { scheduleId, version } = await schedule();
    let time = 100;
    for (const minutes of [1, 2, 4, 8]) {
      const lease = (await s.claim(scheduleId, time))!;
      expect(await s.retry(lease, time)).toBe("pending");
      time += minutes * 60_000;
      expect(await s.load("posts")).toMatchObject({
        requestedAt: 100,
        notifyAt: 100,
        version,
        leaseUntil: null,
        processAt: time,
      });
      expect(await s.claim(scheduleId, time - 1)).toBeNull();
    }
    const last = (await s.claim(scheduleId, time))!;
    expect(await s.recover(scheduleId, last.leaseUntil - 1)).toBe("skipped");
    expect(await s.candidates("processing", last.leaseUntil, 1)).toEqual([scheduleId]);
    expect(await s.claim(scheduleId, last.leaseUntil)).toBeNull();
    expect(await reopen().publicationSchedules.recover(scheduleId, last.leaseUntil)).toBe("failed");
    expect(await s.recover(scheduleId, last.leaseUntil + 1)).toBe("skipped");
    expect(await s.load("posts")).toMatchObject({
      state: "failed",
      reason: "attempts_exhausted",
      attempts: 5,
    });
  },
);

contract(
  "SP2 expired and superseded holders cannot settle or delay successors",
  async (runtime, expect) => {
    const { s, schedule, manager, request, content, at } = await setup(runtime);
    const observed = (await content.prepareScheduledPublication(admin, contentEntryId("posts")))
      .observed;
    const first = await schedule();
    const lease = (await s.claim(first.scheduleId, 100))!;
    expect(await s.settle(lease, observed, "invalid_draft", clockAt(60100))).toBe("skipped");
    const next = (await s.claim(first.scheduleId, 60100))!;
    expect(await s.retry(lease, 60100)).toBe("skipped");
    at(60101);
    expect(
      (await manager().manage(second, { ...request("posts", first.version), requestedAt: 60200 }))
        .kind,
    ).toBe("accepted");
    const winner = (await s.load("posts"))!;
    expect(await s.settle(next, observed, "invalid_draft", clockAt(60102))).toBe("skipped");
    expect(await s.load("posts")).toEqual(winner);
    const latest = (await s.claim(winner.scheduleId, 60200))!;
    at(60201);
    await manager().manage(admin, {
      operation: "cancel",
      requestKey: "cancel",
      entryId: "posts",
      expectedVersion: winner.version,
    });
    expect(await s.settle(latest, observed, "invalid_draft", clockAt(60202))).toBe("skipped");
    expect(await s.load("posts")).toMatchObject({ state: "cancelled" });
  },
);

contract(
  "SP2 terminal settlement checks current authority before already-current",
  async (runtime, expect) => {
    const { s, schedule, content, r, sql } = await setup(runtime);
    for (const id of ["settings", "home"]) {
      await r.publish(publish(id, 1, 5));
      const { scheduleId } = await schedule(id);
      const lease = (await s.claim(scheduleId, 100))!;
      const observed = (await content.prepareScheduledPublication(admin, contentEntryId(id)))
        .observed;
      if (id === "home") await sql.run("update user set disabled=1 where id='admin'");
      expect(await s.settle(lease, observed, null, clockAt(105))).toBe(
        id === "home" ? "failed" : "current",
      );
      expect(await s.load(id)).toMatchObject({
        reason: id === "home" ? "authority_lost" : null,
        targetVersion: null,
      });
    }
  },
);

contract(
  "SP2 atomic publication replaces projections, invalidates previews and coalesces",
  async (runtime, expect) => {
    const { content, s, schedule, r, sql, at } = await setup(runtime);
    let targetVersion = 0;
    for (const id of ["posts", "testimonials", "home", "settings"]) {
      const pending = await schedule(id);
      const lease = (await s.claim(pending.scheduleId, 100))!;
      at(120);
      const candidate = await content.prepareScheduledPublication(admin, contentEntryId(id));
      if (candidate.kind !== "ready") throw Error("Invalid candidate");
      if (id === "posts") await beginPreview(r, candidate.prepared.entry, "preview");
      expect(await s.publish(lease, candidate.prepared, clockAt(130))).toBe("published");
      targetVersion++;
      expect(await s.load(id)).toMatchObject({
        state: "published",
        completedAt: 130,
        targetVersion,
        revision: 1,
        leaseUntil: null,
        processAt: null,
      });
      expect(await r.publishedContentVersion()).toBe(targetVersion);
      const stored = await r.load({ entryId: contentEntryId(id) });
      expect(stored?.published?.updatedBy.id).toBe(admin.id);
      expect(stored?.draft.updatedBy.id).toBe(editor.id);
      if (id === "posts") {
        expect(stored?.published?.fields).toEqual({ show: false, body: "text" });
        expect(stored?.draft.fields.privateText).toBe("hidden");
        expect(await r.loadPublic("/blog/post")).not.toBeNull();
        expect((await r.preview.currentPreview(stored!.id, unixMilliseconds(131)))?.state).toBe(
          "invalidated",
        );
      }
      expect(
        await sql.all(
          "select json_extract(payload_json,'$.targetVersion') as target from outbox_events",
        ),
      ).toEqual([{ target: targetVersion }]);
      expect(await s.publish(lease, candidate.prepared, clockAt(140))).toBe("skipped");
      at(10);
    }
    expect(await sql.all("select path from published_routes")).toHaveLength(2);
  },
);

contract(
  "SP2 publication checks scheduler and latest saved configuration at commit",
  async (runtime, expect) => {
    const { r, sql, s, content, schedule } = await setup(runtime);
    for (const id of ["posts", "settings", "home"]) {
      const pending = await schedule(id);
      const lease = (await s.claim(pending.scheduleId, 100))!;
      const candidate = await content.prepareScheduledPublication(admin, contentEntryId(id));
      if (candidate.kind !== "ready") throw Error("Invalid candidate");
      if (id === "posts")
        await r.saveCompleteDraft(save(id, 1, 102, { slug: "post", fields: { body: "later" } }));
      if (id === "settings")
        await sql.run("update content_models set projection_hash='changed' where key='settings'");
      if (id === "home") await sql.run("update user set role='editor' where id='admin'");
      expect(await s.publish(lease, candidate.prepared, clockAt(105))).toBe(
        id === "home" ? "failed" : "pending",
      );
      expect(await s.load(id)).toMatchObject(
        id === "home" ? { reason: "authority_lost" } : { processAt: 60105 },
      );
    }
    expect(await r.publishedContentVersion()).toBe(0);
  },
);

contract(
  "SP2 delayed release uses the latest integration save under the replacement publisher",
  async (runtime, expect) => {
    const { content, s, clock, at, r, sql, schedule, manager, request } = await setup(runtime);
    const entryId = contentEntryId("posts");
    const write = (expectedRevision: number, actor: typeof admin) =>
      content.save({
        entryId,
        actor,
        expectedRevision,
        title: "v" + (expectedRevision + 1),
        fields: { body: "text" },
        slug: "post",
        blocks: [],
      });
    const delegated = (id: string) => ({
      id: actorId(id),
      role: "editor" as const,
      authority: { permissions: ["content:write" as const], operations: ["save"] },
    });
    await write(1, editor);
    await write(2, editor);
    await write(3, delegated("import"));
    const initial = await schedule("posts", 4);
    const input = request("posts", initial.version, 4);
    const next = await manager().manage(second, input);
    if (next.kind !== "accepted") throw Error("Expected replacement");
    await sql.run("update user set disabled=1 where id='admin'");
    await write(4, editor);
    at(103);
    await write(5, delegated("mcp"));
    at(105);
    expect(await processPublicationSchedule(s, initial.scheduleId, content, clock)).toBe("skipped");
    expect(await processPublicationSchedule(s, next.schedule.scheduleId, content, clock)).toBe(
      "published",
    );
    const receipt = await s.load("posts");
    expect(receipt).toMatchObject({
      state: "published",
      revision: 6,
      requestedAt: 100,
      completedAt: 105,
      targetVersion: 1,
    });
    expect(await r.load({ entryId })).toMatchObject({
      published: { title: "v6", updatedBy: { id: second.id } },
      draft: { updatedBy: { id: "mcp" } },
    });
    expect(await manager().manage(second, input)).toEqual({ kind: "accepted", schedule: receipt });
    expect(
      await manager().manage(second, {
        operation: "cancel",
        entryId,
        requestKey: "late",
        expectedVersion: next.schedule.version,
      }),
    ).toEqual({ kind: "conflict" });
  },
);

contract(
  "SP2 account deletion disable and demotion during validation are terminal",
  async (runtime, expect) => {
    const { s, schedule, content, sql, clock, at, r } = await setup(runtime);
    for (const [id, change] of [
      ["posts", "update user set role='editor'"],
      ["settings", "update user set disabled=1"],
      ["home", "delete from user"],
    ] as const) {
      at(10);
      const pending = await schedule(id);
      at(100);
      expect(
        await processPublicationSchedule(
          s,
          pending.scheduleId,
          {
            async prepareScheduledPublication(...args) {
              const candidate = await content.prepareScheduledPublication(...args);
              await sql.run(change + " where id='admin'");
              return candidate;
            },
          },
          clock,
        ),
      ).toBe("failed");
      if (id === "home") await seedSessionActor(sql, admin);
      else await sql.run("update user set role='admin',disabled=0 where id='admin'");
      expect(await processPublicationSchedule(s, pending.scheduleId, content, clock)).toBe(
        "skipped",
      );
      expect(await s.load(id)).toMatchObject({ reason: "authority_lost", attempts: 1 });
    }
    expect(await r.publishedContentVersion()).toBe(0);
  },
);

contract(
  "SP2 validation failures require fresh action and preserve prior output",
  async (runtime, expect) => {
    const { s, content, schedule, r, clock, at, manager, request } = await setup(runtime);
    const entryId = contentEntryId("posts");
    await r.publish(publish(entryId, 1, 2));
    let pending = await schedule();
    let revision = 1;
    for (const [fields, reason] of [
      [{}, "invalid_draft"],
      [{ body: "new", link: encodeEntryLink("home") }, "dependency_unavailable"],
      [{ body: "new", related: "testimonials" }, "dependency_unavailable"],
    ] as const) {
      const write = async (data: typeof fields | { body: string }) =>
        content.save({
          actor: editor,
          entryId,
          expectedRevision: revision++,
          slug: "post",
          title: "next",
          blocks: [],
          fields: data,
        });
      await write(fields);
      at(pending.requestedAt);
      expect(await processPublicationSchedule(s, pending.scheduleId, content, clock)).toBe(
        "failed",
      );
      expect(await s.load(entryId)).toMatchObject({ reason, state: "failed" });
      await write({ body: "repaired" });
      expect(await processPublicationSchedule(s, pending.scheduleId, content, clock)).toBe(
        "skipped",
      );
      const next = await manager().manage(admin, {
        ...request(entryId, (await s.load(entryId))!.version, revision),
        requestedAt: pending.requestedAt + 100,
      });
      if (next.kind !== "accepted" || next.schedule.state !== "pending")
        throw Error("Expected new schedule");
      pending = next.schedule;
    }
    expect(await r.publishedContentVersion()).toBe(1);
    expect((await r.load({ entryId }))?.published?.revision).toBe(1);
  },
);

contract(
  "SP2 processor handles occupied route and unchanged global without a build",
  async (runtime, expect) => {
    const { s, content, schedule, r, clock, at } = await setup(runtime);
    await r.publish(publish("settings", 1, 5));
    const global = await schedule("settings");
    const post = await schedule();
    await r.create({
      entry: entry("other", "posts", { updatedAt: 20, slug: "post" }),
      mediaReferences: [],
    });
    await r.publish(publish("other", 1, 25));
    at(100);
    expect(await processPublicationSchedule(s, global.scheduleId, content, clock)).toBe("current");
    expect(await processPublicationSchedule(s, post.scheduleId, content, clock)).toBe("failed");
    expect(await s.load("posts")).toMatchObject({ reason: "route_conflict" });
    expect(await s.load("settings")).toMatchObject({ revision: 1, targetVersion: null });
    expect(await r.publishedContentVersion()).toBe(2);
  },
);

contract(
  "SP2 immediate and delegated publication cancel only newly effective work",
  async (runtime, expect) => {
    const { content, s, clock, at, schedule, manager, request, r } = await setup(runtime);
    for (const id of ["posts", "testimonials", "home"]) {
      at(10);
      const pending = await schedule(id);
      const entryId = contentEntryId(id);
      const actor =
        id === "posts"
          ? admin
          : {
              ...admin,
              id: actorId(id === "home" ? "mcp" : "import"),
              authority: { permissions: ["content:publish" as const], operations: ["publish"] },
            };
      const input = { actor, entryId, expectedRevision: 1, idempotencyKey: "immediate" };
      at(100);
      const lease = (await s.claim(pending.scheduleId, 100))!;
      const ready = await content.prepareScheduledPublication(admin, entryId);
      if (ready.kind !== "ready") throw Error("Expected candidate");
      const published = await content.publish(input);
      const cancelled = (await s.load(id))!;
      expect(cancelled).toMatchObject({
        state: "cancelled",
        reason: "published",
        leaseUntil: null,
      });
      expect(await s.publish(lease, ready.prepared, clockAt(105))).toBe("skipped");
      expect(await processPublicationSchedule(s, pending.scheduleId, content, clock)).toBe(
        "skipped",
      );
      const fresh = await manager().manage(admin, {
        ...request(id, cancelled.version),
        requestedAt: 200,
      });
      expect(fresh.kind).toBe("accepted");
      expect((await content.publish(input)).publication).toBe("replayed");
      expect(await s.load(id)).toMatchObject({ state: "pending" });
      const remove = {
        actor: admin,
        entryId,
        expectedPublishedSnapshotId: published.entry.published!.id,
        idempotencyKey: "remove",
      };
      await content.unpublish(remove);
      const removed = (await s.load(id))!;
      expect(removed).toMatchObject({ state: "cancelled", reason: "unpublished" });
      await manager().manage(admin, { ...request(id, removed.version), requestedAt: 200 });
      await content.unpublish(remove);
      expect(await s.load(id)).toMatchObject({ state: "pending" });
    }
    expect(await r.publishedContentVersion()).toBe(6);
  },
);

contract(
  "SP2 group cancels only published members and preserves its build obligation",
  async (runtime, expect) => {
    const { content, s, schedule, r, sql, at } = await setup(runtime);
    const groups = r.publicationGroups;
    for (const id of ["same", "stale"])
      await r.create({
        entry: entry(id, "posts", { updatedAt: 2, slug: id, fields: { body: "text" } }),
        mediaReferences: [],
      });
    await r.publish(publish("same", 1, 5));
    const ids = ["posts", "same", "stale"];
    for (const id of ids) await schedule(id);
    const receipt = await groups.admit(
      {
        actorId: admin.id,
        modelKey: "posts",
        requestKey: "group",
        selection: ids.map((entryId) => ({ entryId, revision: 1 })),
      },
      20,
    );
    if (receipt.kind !== "accepted") throw Error("Expected group");
    await r.saveCompleteDraft(save("stale", 1, 25, { slug: "stale", fields: { body: "text" } }));
    at(30);
    for (let i = 0; i < 4; i++) {
      const lease = (await groups.claim(receipt.groupId, 30))!;
      await advancePublicationGroup(groups, lease, content, () => 30);
    }
    expect(await groups.page(receipt.groupId, admin.id, "posts", -1, 3, 31)).toMatchObject({
      counts: { published: 1, current: 1, failed: 1 },
      receipt: { targetVersion: 2 },
    });
    expect(await sql.all("select id from outbox_events")).toHaveLength(1);
    expect(await s.load("same")).toMatchObject({ state: "pending" });
    expect(await s.load("stale")).toMatchObject({ state: "pending" });
    const terminal = await s.load("posts");
    expect(terminal).toMatchObject({ state: "cancelled", reason: "published" });
    await r.saveCompleteDraft(save("posts", 1, 35, { slug: "post", fields: { body: "new" } }));
    expect((await r.load({ entryId: contentEntryId("posts") }))?.published?.revision).toBe(1);
    await r.publish(publish("posts", 2, 40));
    expect(await s.load("posts")).toEqual(terminal);
  },
);

contract(
  "SP2 revert and duplicate preserve intent while Trash and restore never revive it",
  async (runtime, expect) => {
    const { content, s, schedule, r, clock, at } = await setup(runtime);
    const entryId = contentEntryId("posts");
    await content.publish({ actor: admin, entryId, expectedRevision: 1 });
    const pending = await schedule();
    const duplicate = await content.duplicate({ actor: editor, entryId });
    expect(await s.load(duplicate.id)).toBeNull();
    await content.revertDraft({ actor: editor, entryId, expectedRevision: 1 });
    await content.save({
      actor: editor,
      entryId,
      expectedRevision: 2,
      title: "later",
      slug: "post",
      blocks: [],
      fields: { body: "text" },
    });
    expect(await s.load(entryId)).toEqual(pending);
    const trash = new EntryTrashUseCases({
      activeEntries: r,
      trash: r,
      clock,
      retention: { retentionDays: 7 },
    });
    const move = { entryId, expectedRevision: 3 };
    await expect(trash.move(editor, move)).rejects.toMatchObject({ code: "AUTHORIZATION_DENIED" });
    expect(await s.load(entryId)).toEqual(pending);
    expect(await trash.move(admin, move)).toMatchObject({ status: "moved" });
    expect(await trash.restore(editor, { entryId, expectedRevision: 4 })).toMatchObject({
      status: "restored",
    });
    expect(await s.load(entryId)).toMatchObject({ state: "cancelled", reason: "trashed" });
    at(101);
    expect(await processPublicationSchedule(s, pending.scheduleId, content, clock)).toBe("skipped");
    expect(await r.publishedContentVersion()).toBe(2);
    expect((await r.load({ entryId }))?.published).toBeUndefined();
  },
);

for (const grouped of [false, true])
  for (const published of [false, true]) {
    contract(
      `SP2 Trash cancellation grouped=${grouped} published=${published}`,
      async (runtime, expect) => {
        const { move, r, sql, s } = await trashCase(runtime, published, grouped);
        const events = await sql.all("select * from outbox_events");
        expect(await move()).toBe(grouped ? "member" : "moved");
        expect(await s.load("posts")).toBeNull();
        expect(await sql.get("select state,reason from entry_publication_schedules")).toEqual({
          state: "cancelled",
          reason: "trashed",
        });
        expect(await r.publishedContentVersion()).toBe(published ? 2 : 0);
        if (!published || grouped)
          expect(await sql.all("select * from outbox_events")).toEqual(events);
      },
    );
  }

for (const invalid of [false, true]) {
  contract(
    `SP2 a concurrent save fences validation invalid=${invalid}`,
    async (runtime, expect) => {
      const { s, schedule, content, clock, at, reopen, r } = await setup(runtime);
      const { scheduleId } = await schedule();
      const entryId = contentEntryId("posts");
      if (invalid) await r.saveCompleteDraft(save(entryId, 1, 25, { slug: "post" }));
      at(100);
      const peer = reopen();
      const expected = invalid ? 2 : 1;
      const result = await processPublicationSchedule(
        s,
        scheduleId,
        {
          async prepareScheduledPublication(...args) {
            const candidate = await content.prepareScheduledPublication(...args);
            expect(candidate.kind).toBe(invalid ? "invalid" : "ready");
            await peer.saveCompleteDraft(
              save(entryId, expected, 101, { slug: "post", fields: { body: "won" } }),
            );
            at(102);
            return candidate;
          },
        },
        clock,
      );
      expect(result).toBe("pending");
      expect(await peer.publishedContentVersion()).toBe(0);
      expect(await peer.publicationSchedules.load(entryId)).toMatchObject({
        state: "pending",
        processAt: 60102,
        reason: null,
      });
      at(60102);
      expect(await processPublicationSchedule(s, scheduleId, content, clock)).toBe("published");
      expect((await peer.load({ entryId }))?.published).toMatchObject({
        revision: expected + 1,
        fields: { body: "won" },
      });
    },
  );
}

contract(
  "SP2 cancellation during validation defeats an otherwise valid completion",
  async (runtime, expect) => {
    const { s, schedule, manager, content, clock, at, reopen } = await setup(runtime);
    const { scheduleId, version } = await schedule();
    const peer = reopen();
    at(100);
    const result = await processPublicationSchedule(
      s,
      scheduleId,
      {
        async prepareScheduledPublication(...args) {
          const candidate = await content.prepareScheduledPublication(...args);
          expect(
            (
              await manager(peer.publicationSchedules).manage(second, {
                operation: "cancel",
                requestKey: "stop",
                expectedVersion: version,
                entryId: "posts",
              })
            ).kind,
          ).toBe("accepted");
          return candidate;
        },
      },
      clock,
    );
    expect(result).toBe("skipped");
    expect(await peer.publishedContentVersion()).toBe(0);
    expect(await peer.publicationSchedules.load("posts")).toMatchObject({
      state: "cancelled",
      reason: "manual",
    });
  },
);
