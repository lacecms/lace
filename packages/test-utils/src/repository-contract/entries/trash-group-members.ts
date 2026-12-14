import { processSelectedTrashMember } from "@lacecms/application";
import type { TrashReviewScope } from "@lacecms/application";
import { blockKey, contentModelKey, type ContentEntry } from "@lacecms/domain";
import { admin, editor, registerContract, type RepositoryContractCase } from "../shared.js";
import { admit, selection, trashGroupFixture } from "./trash-group-fixture.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const retention = { retentionDays: 7 };
const posts = contentModelKey("posts");

const moveScope = (...entries: readonly ContentEntry[]): TrashReviewScope => ({
  action: "move",
  modelKey: posts,
  selection: selection(...entries),
});

const retainedSelection = (...entries: readonly ContentEntry[]) =>
  selection(...entries).map((member) => ({
    ...member,
    expectedRevision: member.expectedRevision + 1,
  }));

contract(
  "Trash group members process published referrers first and keep public obligations with their results",
  async (runtime, expect) => {
    const { groups, create, publish, save, reopen, repository, clock, sql } =
      await trashGroupFixture(runtime);
    const target = await create("target");
    const source = await create("source", { other: target.id, url: `entry:${target.id}` });
    const unrelated = await create("unrelated");
    const independent = await create("independent");
    await publish(target);
    await publish(source);
    const before = await repository.publishedContentVersion();
    const events = await sql.all("select * from outbox_events order by id");
    const groupId = await admit(groups, admin, "order", moveScope(target, source, independent));

    // An unrelated graph bump still permits the exact reviewed impact.
    await save(unrelated, { url: `entry:${unrelated.id}` });
    const worker = repository.trashGroups.worker;
    const lease = (await worker.claimTrashGroup(groupId, clock.now()))!;
    expect(await worker.claimTrashGroup(groupId, clock.now())).toBeNull();
    expect(await processSelectedTrashMember(worker, lease, retention, clock)).toMatchObject({
      status: "member",
      item: { entryId: source.id, status: "moved", removedPublicVersion: before + 1 },
    });
    expect(await worker.releaseTrashGroup(lease, clock.now())).toBe(true);
    expect(await worker.nextTrashMember(lease, clock.now())).toBeNull();

    const restarted = reopen().trashGroups.worker;
    const resumed = (await restarted.claimTrashGroup(groupId, clock.now()))!;
    expect(await processSelectedTrashMember(restarted, resumed, retention, clock)).toMatchObject({
      item: { entryId: target.id, status: "moved", removedPublicVersion: before + 2 },
    });
    expect(await processSelectedTrashMember(restarted, resumed, retention, clock)).toMatchObject({
      item: { entryId: independent.id, status: "moved", removedPublicVersion: null },
    });
    expect(await processSelectedTrashMember(restarted, resumed, retention, clock)).toEqual({
      status: "no-member",
    });
    expect(await repository.publishedContentVersion()).toBe(before + 2);
    expect(await sql.all("select * from outbox_events order by id")).toEqual(events);
    expect(
      await sql.all("select purge_at from content_entries where id in (?,?)", source.id, target.id),
    ).toEqual(Array.from({ length: 2 }, () => ({ purge_at: clock.now() + 7 * 86_400_000 })));
    const page = await groups.page(admin, groupId, { limit: 2 });
    expect(page?.items.map((item) => item.entryId)).toEqual([source.id, target.id]);
    expect(
      (await groups.page(admin, groupId, { limit: 2, after: page!.nextCursor! }))?.items,
    ).toMatchObject([{ entryId: independent.id, status: "moved" }]);
  },
);

contract(
  "Trash group members reject live blockers and changed impact without losing independent successes",
  async (runtime, expect) => {
    const { groups, create, publish, save, repository, clock } = await trashGroupFixture(runtime);
    const target = await create("target");
    const victim = await create("victim");
    const ref = await create("referrer", { other: target.id });
    const independent = await create("independent");
    await publish(target);
    await publish(victim);
    await publish(ref);
    const groupId = await admit(
      groups,
      admin,
      "partial",
      moveScope(target, ref, victim, independent),
    );

    await save(ref, {});
    const added = await create("new-link", { url: `entry:${victim.id}` });
    await publish(added);
    const worker = repository.trashGroups.worker;
    const lease = (await worker.claimTrashGroup(groupId, clock.now()))!;
    for (const [entryId, reason] of [
      [ref.id, "CONTENT_REVISION_CONFLICT"],
      [target.id, "CONTENT_REFERENCES_IN_USE"],
      [victim.id, "CONTENT_LINK_IMPACT_CHANGED"],
    ] as const) {
      expect(await processSelectedTrashMember(worker, lease, retention, clock)).toMatchObject({
        item: { entryId, status: "failed", reason },
      });
      expect(await repository.load({ entryId })).toHaveProperty("published");
    }
    expect(await processSelectedTrashMember(worker, lease, retention, clock)).toMatchObject({
      item: { entryId: independent.id, status: "moved" },
    });
  },
);

contract(
  "Trash group members compare locations even when the reviewed usage count stays the same",
  async (runtime, expect) => {
    const { groups, create, save, repository, clock } = await trashGroupFixture(runtime);
    const target = await create("target");
    const source = await create("source", { other: target.id });
    const groupId = await admit(groups, editor, "changed-reference", moveScope(target));
    await save(source, { related: [target.id] });
    const worker = repository.trashGroups.worker;
    const lease = (await worker.claimTrashGroup(groupId, clock.now()))!;
    expect(await processSelectedTrashMember(worker, lease, retention, clock)).toMatchObject({
      item: { status: "failed", reason: "CONTENT_REFERENCE_IMPACT_CHANGED" },
    });
    expect(await repository.load({ entryId: target.id })).toEqual(target);
  },
);

contract(
  "Trash group members recheck publication authority after earlier commits and reject expired leases",
  async (runtime, expect) => {
    const { groups, create, publish, setTime, repository, clock, sql } =
      await trashGroupFixture(runtime);
    const first = await create("first");
    const second = await create("second");
    const draft = await create("draft");
    await publish(first);
    await publish(second);
    const version = await repository.publishedContentVersion();
    const groupId = await admit(groups, admin, "authority", moveScope(first, second, draft));
    const worker = repository.trashGroups.worker;
    const expired = (await worker.claimTrashGroup(groupId, clock.now()))!;
    const staged = (await worker.nextTrashMember(expired, clock.now()))!;
    if (staged.action !== "move") throw new Error("Missing move work.");
    setTime(expired.expiresAt);
    expect(
      await worker.commitTrashMember(
        expired,
        { action: "move", work: staged, purgeAt: null },
        clock.now(),
      ),
    ).toBeNull();
    const live = (await worker.claimTrashGroup(groupId, clock.now()))!;
    expect(await processSelectedTrashMember(worker, live, retention, clock)).toMatchObject({
      item: { entryId: first.id, status: "moved", removedPublicVersion: version + 1 },
    });
    await sql.run("update user set role='editor' where id=?", admin.id);
    expect(await processSelectedTrashMember(worker, live, retention, clock)).toMatchObject({
      item: { entryId: second.id, status: "failed", reason: "AUTHORIZATION_DENIED" },
    });
    expect(await processSelectedTrashMember(worker, live, retention, clock)).toMatchObject({
      item: { entryId: draft.id, status: "moved", removedPublicVersion: null },
    });
    expect(await groups.recover({ ...admin, role: "editor" }, "authority")).toBeNull();
    expect(await repository.load({ entryId: second.id })).toHaveProperty("published");
    expect(await repository.publishedContentVersion()).toBe(version + 1);
  },
);

contract(
  "Trash group members retry a bounded number of times and roll back a move with its result",
  async (runtime, expect) => {
    const { groups, create, publish, reopen, repository, setTime, clock, sql } =
      await trashGroupFixture(runtime);
    const first = await create("first");
    const second = await create("second");
    await publish(first);
    const version = await repository.publishedContentVersion();
    const groupId = await admit(groups, admin, "rollback", moveScope(first, second));
    const good = repository.trashGroups.worker;
    const faulted = reopen({
      beforeMutation: (point) => {
        if (point === "trash-group.result") throw new Error("result write failed");
      },
    }).trashGroups.worker;
    const transient = {
      nextTrashMember: good.nextTrashMember.bind(good),
      failTrashMember: good.failTrashMember.bind(good),
      retryTrashMember: good.retryTrashMember.bind(good),
      async commitTrashMember(...args: Parameters<typeof good.commitTrashMember>) {
        try {
          return await faulted.commitTrashMember(...args);
        } catch (error) {
          throw Object.assign(new Error("storage interrupted", { cause: error }), {
            code: "STORAGE_UNAVAILABLE",
          });
        }
      },
    };
    for (const delay of [1_000, 2_000, 0]) {
      const lease = (await good.claimTrashGroup(groupId, clock.now()))!;
      const work = (await good.nextTrashMember(lease, clock.now()))!;
      if (work.action !== "move") throw new Error("Missing retry work.");
      if (delay === 1_000) {
        await expect(
          faulted.commitTrashMember(lease, { action: "move", work, purgeAt: null }, clock.now()),
        ).rejects.toThrow();
        expect(await groups.page(admin, groupId, { limit: 2 })).toMatchObject({
          counts: { pending: 2 },
        });
      }
      const result = await processSelectedTrashMember(transient, lease, retention, clock);
      expect(result).toMatchObject({
        item: delay > 0 ? { status: "pending" } : { status: "failed", reason: "RETRY_EXHAUSTED" },
      });
      expect(await repository.load({ entryId: first.id })).toHaveProperty("published");
      expect(await repository.publishedContentVersion()).toBe(version);
      expect(await sql.get("select deleted_at from content_entries where id=?", first.id)).toEqual({
        deleted_at: null,
      });
      if (delay > 0) {
        expect(await good.dueTrashGroups(clock.now(), 1)).toEqual([]);
        setTime(clock.now() + delay);
      }
      expect(await good.releaseTrashGroup(lease, clock.now())).toBe(false);
    }
    const lease = (await good.claimTrashGroup(groupId, clock.now()))!;
    expect(await processSelectedTrashMember(good, lease, retention, clock)).toMatchObject({
      item: { entryId: second.id, status: "moved" },
    });
  },
);

contract(
  "Trash group members restore only reviewed drafts and purge only the retained incarnation",
  async (runtime, expect) => {
    const { groups, create, block, service, reopen, repository, clock, sql } =
      await trashGroupFixture(runtime);
    const dependency = await create("dependency");
    const post = await create("post", { other: dependency.id }, [
      {
        key: blockKey("reference"),
        type: block.type,
        schemaVersion: 1,
        position: 1000,
        hidden: true,
        settings: {},
        data: { values: [{ entry: dependency.id }] },
      },
    ]);
    const testimonial = await service.create({
      actor: editor,
      modelKey: "testimonials",
      title: "Testimonial",
      fields: {},
      blocks: [],
    });
    await service.delete({ actor: admin, ...selection(post)[0]! });
    await service.delete({ actor: admin, ...selection(dependency)[0]! });
    await service.delete({ actor: editor, ...selection(testimonial)[0]! });
    const retained = retainedSelection(post, testimonial);
    const restore = await admit(groups, editor, "restore-selected", {
      action: "restore",
      selection: retained,
    });
    const purge = await admit(groups, admin, "purge-selected", {
      action: "purge",
      selection: [...retained, ...retainedSelection(dependency)],
    });
    const worker = repository.trashGroups.worker;
    const restoreLease = (await worker.claimTrashGroup(restore, clock.now()))!;
    const purgeLease = (await worker.claimTrashGroup(purge, clock.now()))!;
    const faulted = reopen({
      beforeMutation: (point) => {
        if (point === "trash-group.result") throw new Error("result write failed");
      },
    }).trashGroups.worker;
    const postWork = (await worker.nextTrashMember(restoreLease, clock.now()))!;
    if (postWork.action !== "restore") throw new Error("Missing restore work.");
    await expect(faulted.commitTrashMember(restoreLease, postWork, clock.now())).rejects.toThrow();
    expect(await repository.load({ entryId: post.id })).toBeNull();
    expect(await processSelectedTrashMember(worker, restoreLease, retention, clock)).toMatchObject({
      item: {
        entryId: post.id,
        status: "restored",
        warnings: [
          { path: "/fields/other", targetId: dependency.id },
          { path: "/blocks/0/data/values/0/entry", targetId: dependency.id },
        ],
      },
    });
    expect(await processSelectedTrashMember(worker, purgeLease, retention, clock)).toMatchObject({
      item: { entryId: post.id, status: "failed", reason: "ENTRY_MISSING" },
    });
    expect(await processSelectedTrashMember(worker, purgeLease, retention, clock)).toMatchObject({
      item: { entryId: testimonial.id, status: "purged" },
    });
    expect(await processSelectedTrashMember(worker, restoreLease, retention, clock)).toMatchObject({
      item: { entryId: testimonial.id, status: "failed", reason: "ENTRY_MISSING" },
    });
    const dependencyWork = (await worker.nextTrashMember(purgeLease, clock.now()))!;
    if (dependencyWork.action !== "purge") throw new Error("Missing purge work.");
    await expect(
      faulted.commitTrashMember(purgeLease, dependencyWork, clock.now()),
    ).rejects.toThrow();
    expect(await sql.get("select id from content_entries where id=?", dependency.id)).toBeDefined();
    expect(await processSelectedTrashMember(worker, purgeLease, retention, clock)).toMatchObject({
      item: { entryId: dependency.id, status: "purged" },
    });
    expect(await repository.load({ entryId: post.id })).toMatchObject({
      draft: { revision: 3, fields: post.draft.fields },
    });
    expect(await repository.publishedContentVersion()).toBe(0);
    expect(await sql.all("select * from outbox_events")).toEqual([]);
  },
);
