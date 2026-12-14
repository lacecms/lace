import { finalizeTrashGroup, processSelectedTrashMember } from "@lacecms/application";
import { contentModelKey } from "@lacecms/domain";
import { admin, editor, registerContract, type RepositoryContractCase } from "../shared.js";
import { admit, selection, trashGroupFixture } from "./trash-group-fixture.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const policy = { retentionDays: null };
const posts = contentModelKey("posts");

for (const coalesced of [false, true]) {
  contract(
    `Trash group closure recovers a public removal and ${coalesced ? "coalesces" : "creates"} one covering build`,
    async (runtime, expect) => {
      const { groups, create, publish, repository, clock, setTime, reopen, sql } =
        await trashGroupFixture(runtime);
      const first = await create("removed");
      const second = await create("permission-lost");
      await publish(first);
      await publish(second);

      const groupId = await admit(groups, admin, "cover-public-removal", {
        action: "move",
        modelKey: posts,
        selection: selection(first, second),
      });
      const worker = repository.trashGroups.worker;
      const lease = (await worker.claimTrashGroup(groupId, clock.now()))!;
      expect(await finalizeTrashGroup(worker, lease, clock)).toEqual({ status: "not-closed" });
      const eventQuery =
        "select id,payload_json,available_at from outbox_events where processed_at is null order by id";
      const queuedBeforeMove = await sql.all(eventQuery);
      expect(await processSelectedTrashMember(worker, lease, policy, clock)).toMatchObject({
        item: { entryId: first.id, status: "moved", removedPublicVersion: 3 },
      });
      expect(await sql.all(eventQuery)).toEqual(queuedBeforeMove);

      // Another public change advances the version between removal and closure.
      const other = await create("unrelated");
      await publish(other);
      const [previousEvent] = await sql.all<{ id: string }>(eventQuery);
      if (!coalesced)
        await sql.run(
          "update outbox_events set processed_at=? where processed_at is null",
          clock.now(),
        );
      const queuedBeforeClosure = await sql.all(eventQuery);
      await sql.run("update user set role='editor' where id=?", admin.id);

      setTime(lease.expiresAt);
      const interrupted = reopen({
        beforeMutation(checkpoint) {
          if (checkpoint === "trash-group.close")
            throw new Error("Consumer stopped before closure");
        },
      }).trashGroups.worker;
      const retryLease = (await interrupted.claimTrashGroup(groupId, clock.now()))!;
      expect(
        await processSelectedTrashMember(interrupted, retryLease, policy, clock),
      ).toMatchObject({
        item: { entryId: second.id, status: "failed", reason: "AUTHORIZATION_DENIED" },
      });
      await expect(finalizeTrashGroup(interrupted, retryLease, clock)).rejects.toThrow();
      expect(await sql.all(eventQuery)).toEqual(queuedBeforeClosure);
      expect(
        await sql.get("select closed_at,receipt_json from entry_trash_groups where id=?", groupId),
      ).toEqual({ closed_at: null, receipt_json: null });
      expect(await repository.publishedContentVersion()).toBe(4);
      expect(await repository.load({ entryId: second.id })).toHaveProperty("published");

      setTime(retryLease.expiresAt);
      const restarted = reopen().trashGroups.worker;
      const live = (await restarted.claimTrashGroup(groupId, clock.now()))!;
      expect(await finalizeTrashGroup(restarted, retryLease, clock)).toEqual({
        status: "not-closed",
      });
      const outcome = await finalizeTrashGroup(restarted, live, clock);
      const pending = await sql.all<{ id: string; payload_json: string }>(eventQuery);
      expect(pending).toHaveLength(1);
      const [event] = pending;
      expect(event!.id === previousEvent?.id).toBe(coalesced);
      expect(JSON.parse(event!.payload_json)).toEqual({
        publishedSnapshotId: null,
        reason: "publication",
        requestedAt: clock.now(),
        requestedBy: admin.id,
        targetVersion: 4,
      });
      expect(outcome).toEqual({
        status: "closed",
        build: { eventId: event!.id, targetVersion: 4, coalesced },
      });
      expect(await sql.get("select review_id from entry_trash_groups where id=?", groupId)).toEqual(
        {
          review_id: null,
        },
      );
      expect(await finalizeTrashGroup(restarted, live, clock)).toEqual({ status: "not-closed" });
      expect(await restarted.claimTrashGroup(groupId, live.expiresAt)).toBeNull();
      expect(await sql.all(eventQuery)).toEqual(pending);

      await sql.run("update user set role='admin' where id=?", admin.id);
      expect(await groups.page(admin, groupId, { limit: 2 })).toMatchObject({
        closedAt: clock.now(),
        counts: { moved: 1, failed: 1, pending: 0 },
        build: { eventId: event!.id, targetVersion: 4, coalesced },
      });
    },
  );
}

contract(
  "Trash group closure leaves existing builds untouched for draft moves, restore and purge",
  async (runtime, expect) => {
    const { groups, create, publish, repository, clock, setTime, sql } =
      await trashGroupFixture(runtime);
    const draft = await create("draft-only");
    await publish(await create("unrelated"));
    const existing = await sql.all("select * from outbox_events");
    const worker = repository.trashGroups.worker;
    const run = async (groupId: string) => {
      const lease = (await worker.claimTrashGroup(groupId, clock.now()))!;
      const result = await processSelectedTrashMember(worker, lease, policy, clock);
      expect(await finalizeTrashGroup(worker, lease, clock)).toEqual({
        status: "closed",
        build: null,
      });
      return result;
    };
    const move = await admit(groups, editor, "move-draft", {
      action: "move",
      modelKey: posts,
      selection: selection(draft),
    });
    setTime(2_000);
    expect(await run(move)).toMatchObject({
      item: { status: "moved", removedPublicVersion: null },
    });

    const retained = [{ entryId: draft.id, expectedRevision: draft.draft.revision + 1 }];
    const restore = await admit(groups, editor, "restore-draft", {
      action: "restore",
      selection: retained,
    });
    expect(await run(restore)).toMatchObject({ item: { status: "restored" } });
    const restored = await repository.load({ entryId: draft.id });
    if (!restored) throw new Error("Missing restored draft.");
    const nextMove = await admit(groups, editor, "move-again", {
      action: "move",
      modelKey: posts,
      selection: selection(restored),
    });
    await run(nextMove);
    const purge = await admit(groups, admin, "purge-draft", {
      action: "purge",
      selection: [{ entryId: draft.id, expectedRevision: restored.draft.revision + 1 }],
    });
    expect(await run(purge)).toMatchObject({ item: { status: "purged" } });
    expect(await sql.all("select * from outbox_events")).toEqual(existing);
    expect(await repository.publishedContentVersion()).toBe(1);
  },
);
