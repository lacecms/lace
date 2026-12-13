import { finalizeTrashGroup, processSelectedTrashMember } from "@lacecms/application";
import type { ContentEntry } from "@lacecms/domain";
import { admin, editor, registerContract, type RepositoryContractCase } from "../shared.js";
import { confirmReview, trashGroupFixture } from "./trash-group-fixture.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);

contract(
  "Empty trash rejects same-count membership replacement before admission",
  async (runtime, expect) => {
    const { groups, create, service, repository, clock, sql } = await trashGroupFixture(runtime);
    const empty = await groups.review(admin, { action: "empty" });
    if (empty.status !== "reviewed") throw new Error("Missing Empty trash review.");
    expect(await groups.confirm(admin, confirmReview(empty.review, "empty-site"))).toEqual({
      status: "invalid",
    });

    const first = await create("first");
    const second = await create("second");
    await service.delete({
      entryId: first.id,
      expectedRevision: first.draft.revision,
      actor: editor,
    });
    const reviewed = await groups.review(admin, { action: "empty" });
    if (reviewed.status !== "reviewed") throw new Error("Missing Empty trash review.");
    expect(reviewed.review).toMatchObject({
      membership: { count: 1, membershipVersion: 1, sequenceCeiling: 1 },
    });
    const request = confirmReview(reviewed.review, "membership");
    const { confirmation: _challenge, ...unchallenged } = request;
    expect(await groups.confirm(admin, unchallenged)).toEqual({
      status: "invalid",
    });
    expect(
      await repository.restoreTrashEntry({
        entryId: first.id,
        expectedRevision: first.draft.revision + 1,
        restoredBy: editor,
        restoredAt: clock.now(),
      }),
    ).toMatchObject({ status: "restored" });
    await service.delete({
      entryId: second.id,
      expectedRevision: second.draft.revision,
      actor: editor,
    });
    expect((await repository.listTrash({ limit: 1 })).total).toBe(1);
    expect(await groups.confirm(admin, request)).toEqual({ status: "stale" });
    expect(await sql.all("select id from entry_trash_groups")).toEqual([]);
  },
);

contract(
  "Empty trash resumes indexed windows above 100 and skips restored or replaced entries",
  async (runtime, expect) => {
    const { groups, service, create, repository, reopen, clock, setTime, sql } =
      await trashGroupFixture(runtime);
    const move = ({ id, draft }: ContentEntry) =>
      service.delete({ actor: editor, entryId: id, expectedRevision: draft.revision });
    const restore = ({ id, draft }: ContentEntry) =>
      repository.restoreTrashEntry({
        entryId: id,
        expectedRevision: draft.revision + 1,
        restoredBy: editor,
        restoredAt: clock.now(),
      });

    const replaced = await create("replaced-after-enumeration");
    await move(replaced);
    const testimonial = await service.create({
      actor: editor,
      modelKey: "testimonials",
      title: "Testimonial",
      fields: {},
      blocks: [],
    });
    await move(testimonial);
    for (let index = 0; index < 100; index++) await move(await create(`post-${index}`));
    const restored = await create("restored-before-enumeration");
    await move(restored);
    const purged = await create("purged-before-enumeration");
    await move(purged);

    const reviewed = await groups.review(admin, { action: "empty" });
    if (reviewed.status !== "reviewed") throw new Error("Missing Empty trash review.");
    expect(reviewed.review).toMatchObject({ membership: { count: 104, sequenceCeiling: 104 } });
    const request = confirmReview(reviewed.review, "whole-site");
    const admitted = await groups.confirm(admin, request);
    if (admitted.status !== "accepted") throw new Error(`Admission returned ${admitted.status}.`);
    const { groupId } = admitted;
    expect(await groups.confirm(admin, request)).toEqual({ status: "replayed", groupId });
    expect(await groups.page(admin, groupId, { limit: 1 })).toMatchObject({
      total: 104,
      counts: { pending: 104 },
      items: [],
    });

    const worker = repository.trashGroups.worker;
    const lease = (await worker.claimTrashGroup(groupId, clock.now()))!;
    expect(await finalizeTrashGroup(worker, lease, clock)).toEqual({ status: "not-closed" });
    const interrupted = reopen({
      beforeMutation(checkpoint) {
        if (checkpoint === "trash-group.window") throw new Error("Interrupted window");
      },
    }).trashGroups.worker;
    await expect(interrupted.nextTrashMember(lease, clock.now())).rejects.toThrow();
    expect(
      await sql.get("select sequence_cursor from entry_trash_groups where id=?", groupId),
    ).toEqual({ sequence_cursor: 0 });
    expect(await sql.all("select entry_id from entry_trash_group_items")).toEqual([]);

    const work = await worker.nextTrashMember(lease, clock.now());
    if (work?.action !== "empty") throw new Error("Missing Empty trash member.");
    expect(work).toMatchObject({
      action: "empty",
      member: { entryId: replaced.id, moveSequence: 1 },
    });
    expect(
      await sql.get("select sequence_cursor from entry_trash_groups where id=?", groupId),
    ).toEqual({ sequence_cursor: 20 });
    expect(await sql.all("select entry_id from entry_trash_group_items")).toHaveLength(20);

    const returning = await restore(replaced);
    if (returning.status !== "restored") throw new Error(`Restore returned ${returning.status}.`);
    await move(returning.entry);
    expect(await restore(restored)).toMatchObject({ status: "restored" });
    expect(
      await repository.purgeTrashEntry({
        entryId: purged.id,
        expectedRevision: purged.draft.revision + 1,
        confirmation: purged.draft.title,
        purgedBy: admin,
        purgedAt: clock.now(),
      }),
    ).toEqual({ status: "purged" });
    const late = await create("late");
    await move(late);
    expect(await worker.commitTrashMember(lease, work, clock.now())).toMatchObject({
      entryId: replaced.id,
      status: "skipped",
    });

    const process = (active: typeof worker, claim: typeof lease) =>
      processSelectedTrashMember(active, claim, { retentionDays: null }, clock);
    // Stop after the first window without releasing the lease, as if the consumer crashed.
    for (let index = 1; index < 20; index++)
      expect(await process(worker, lease)).toMatchObject({ item: { status: "purged" } });
    const restarted = reopen().trashGroups.worker;
    setTime(lease.expiresAt);
    const resumed = (await restarted.claimTrashGroup(groupId, clock.now()))!;
    expect(await worker.nextTrashMember(lease, clock.now())).toBeNull();
    for (let index = 20; index < 102; index++)
      expect(await process(restarted, resumed)).toMatchObject({ item: { status: "purged" } });
    expect(await process(restarted, resumed)).toEqual({ status: "no-member" });
    expect(await finalizeTrashGroup(restarted, resumed, clock)).toEqual({
      status: "closed",
      build: null,
    });
    expect(await groups.page(admin, groupId, { limit: 2 })).toMatchObject({
      total: 104,
      counts: { pending: 0, purged: 101, skipped: 3, failed: 0 },
      items: [
        { entryId: replaced.id, status: "skipped" },
        { entryId: testimonial.id, status: "purged" },
      ],
    });
    expect(
      new Set((await repository.listTrash({ limit: 5 })).items.map(({ entryId }) => entryId)),
    ).toEqual(new Set([replaced.id, late.id]));
    expect(await repository.load({ entryId: restored.id })).toHaveProperty("id", restored.id);
    expect(await repository.publishedContentVersion()).toBe(0);
    expect(await sql.all("select * from outbox_events")).toEqual([]);
  },
);
