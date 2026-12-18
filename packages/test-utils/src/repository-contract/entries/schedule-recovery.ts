import { processPublicationSchedule, type ScheduleProcessingPort } from "@lacecms/application";
import { contentEntryId, unixMilliseconds } from "@lacecms/domain";
import {
  admin,
  registerContract,
  publish,
  save,
  type ContractSql,
  type RepositoryContractCase,
} from "../shared.js";
import { beginPreview, previewOutput } from "../preview/fixtures.js";
import { setup, trashCase } from "./schedule-fixture.js";
import { lifecycleState } from "./fixtures.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
async function state(sql: ContractSql) {
  return {
    ...(await lifecycleState(sql)),
    previews: await sql.all("select * from preview_generations"),
    refs: await sql.all("select * from content_entry_link_references"),
    groups: await sql.all("select * from entry_trash_group_items"),
    membership: await sql.all("select * from entry_trash_state"),
  };
}

for (const grouped of [false, true])
  for (const published of [false, true]) {
    contract(
      `SP2 late Trash rollback grouped=${grouped} published=${published}`,
      async (runtime, expect) => {
        const { move, sql, s, reopen, r } = await trashCase(runtime, published, grouped);
        const post = (await r.load({ entryId: contentEntryId("posts") }))!;
        await beginPreview(r, post, "preview");
        const before = await state(sql);
        const scheduled = await s.load(post.id);
        const faulty = reopen({
          beforeMutation(point) {
            if (point === (grouped ? "trash-group.result" : "preview.invalidate"))
              throw Error("late failure");
          },
        });
        await expect(move(faulty)).rejects.toThrow();
        expect(await state(sql)).toEqual(before);
        expect(await reopen().publicationSchedules.load(post.id)).toEqual(scheduled);
        expect(await move()).toBe(grouped ? "member" : "moved");
        expect(await s.load(post.id)).toBeNull();
      },
    );
  }

contract(
  "SP2 receipt failure rolls back content, previews and coalescing before retry",
  async (runtime, expect) => {
    const { content, clock, s, r, sql, reopen, schedule, at } = await setup(runtime);
    const entryId = contentEntryId("posts");
    await r.publish(publish(entryId, 1, 2));
    await r.saveCompleteDraft(
      save(entryId, 1, 3, { slug: "replacement", fields: { body: "changed" } }),
    );
    const { scheduleId } = await schedule(entryId, 2);
    const { claim } = await beginPreview(r, (await r.load({ entryId }))!, "ready");
    await r.preview.claimPreview(claim);
    await r.preview.finalizePreview({
      ...claim,
      output: previewOutput,
      now: unixMilliseconds(130),
      media: [],
    });
    const before = await state(sql);
    const faulty = reopen({
      beforeMutation(point) {
        if (point === "schedule.published") throw Error("injected late error");
      },
    });
    at(150);
    await expect(
      processPublicationSchedule(faulty.publicationSchedules, scheduleId, content, clock),
    ).rejects.toThrow();
    expect(await state(sql)).toEqual(before);
    expect(await r.preview.readyPreview(claim.id, unixMilliseconds(155))).toEqual(previewOutput);
    expect(await s.load(entryId)).toMatchObject({
      state: "pending",
      attempts: 1,
      targetVersion: null,
    });
    at(60150);
    expect(await processPublicationSchedule(s, scheduleId, content, clock)).toBe("published");
    expect(await r.publishedContentVersion()).toBe(2);
    expect(await sql.all("select id from outbox_events")).toHaveLength(1);
    expect(await s.load(entryId)).toMatchObject({
      state: "published",
      attempts: 2,
      targetVersion: 2,
    });
    expect(await r.loadPublic("/blog/post")).toBeNull();
    expect(await r.loadPublic("/blog/replacement")).not.toBeNull();
    expect(await r.preview.readyPreview(claim.id, unixMilliseconds(60151))).toBeNull();
  },
);

for (const entryId of ["posts", "testimonials"]) {
  contract(`SP2 uncertain commit and failed build for ${entryId}`, async (runtime, expect) => {
    const { content, clock, s, r, sql, reopen, schedule, at } = await setup(runtime);
    const { scheduleId } = await schedule(entryId);
    const lost: ScheduleProcessingPort = {
      claim: s.claim.bind(s),
      recover: s.recover.bind(s),
      settle: s.settle.bind(s),
      load: s.load.bind(s),
      async retry() {
        throw Error("Unexpected retry");
      },
      async publish(...args) {
        await s.publish(...args);
        throw Object.assign(Error("response lost"), { code: "STORAGE_UNAVAILABLE" });
      },
    };
    at(120);
    expect(await processPublicationSchedule(lost, scheduleId, content, clock)).toBe("published");
    const receipt = await s.load(entryId);
    expect(receipt).toMatchObject({
      state: "published",
      attempts: 1,
      targetVersion: 1,
      revision: 1,
      completedAt: 120,
    });
    const [job] = await r.claimSiteBuilds({ now: unixMilliseconds(5200), limit: 1 });
    await r.recordSiteBuildFailure({
      leaseId: job!.id,
      now: unixMilliseconds(5201),
      reason: "trigger_unavailable",
      terminal: true,
    });
    at(61000);
    const peer = reopen().publicationSchedules;
    expect(await processPublicationSchedule(peer, scheduleId, content, clock)).toBe("skipped");
    expect(await peer.load(entryId)).toEqual(receipt);
    expect(await r.publishedContentVersion()).toBe(1);
    expect(await sql.all("select id from outbox_events")).toHaveLength(1);
    expect(await sql.all("select status from site_builds")).toEqual([{ status: "failed" }]);
  });
}

contract(
  "SP2 lease expires between publication rejection and failure settlement",
  async (runtime, expect) => {
    const { content, s, schedule, sql } = await setup(runtime);
    const { scheduleId } = await schedule();
    const lease = (await s.claim(scheduleId, 100))!;
    const candidate = await content.prepareScheduledPublication(admin, contentEntryId("posts"));
    if (candidate.kind !== "ready") throw Error("Expected candidate");
    await sql.run("update user set disabled=1 where id='admin'");
    let first = true;
    const clock = {
      now() {
        const time = first ? 101 : lease.leaseUntil;
        first = false;
        return unixMilliseconds(time);
      },
    };
    expect(await s.publish(lease, candidate.prepared, clock)).toBe("skipped");
    expect(await s.load("posts")).toEqual(lease);
    expect(await s.claim(scheduleId, lease.leaseUntil)).toMatchObject({ attempts: 2 });
  },
);
