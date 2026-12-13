import { EntryTrashGroupUseCases } from "@lacecms/application";
import { contentEntryId, contentModelKey, unixMilliseconds } from "@lacecms/domain";
import { confirmReview, selection, trashGroupFixture } from "./trash-group-fixture.js";
import {
  admin,
  editor,
  entry,
  registerContract,
  resolveRoute,
  seedModels,
  seedSessionActor,
  type RepositoryContractCase,
} from "../shared.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);

contract(
  "Trash group review rejects invalid selections and allows cross-model retained selections",
  async (runtime, expect) => {
    const { groups, create, service, sql } = await trashGroupFixture(runtime);
    const post = await create("Post");
    const testimonial = await service.create({
      actor: editor,
      modelKey: "testimonials",
      title: "Testimonial",
      fields: {},
      blocks: [],
    });
    const posts = contentModelKey("posts");
    for (const invalid of [
      selection(),
      selection(post, post),
      Array.from({ length: 101 }, (_, index) => ({
        entryId: contentEntryId(`${post.id}-${index}`),
        expectedRevision: 1,
      })),
      selection(post, testimonial),
    ]) {
      expect(
        await groups.review(editor, { action: "move", modelKey: posts, selection: invalid }),
      ).toEqual({ status: "invalid" });
    }
    expect(await groups.review(editor, { action: "restore", selection: selection(post) })).toEqual({
      status: "stale",
    });
    expect(await sql.all("select id from entry_trash_reviews")).toEqual([]);
    expect(await sql.all("select id from entry_trash_groups")).toEqual([]);

    const singleton = await runtime.open({ resolveModel: resolveRoute });
    await seedModels(singleton.sql, "home");
    await seedSessionActor(singleton.sql, editor);
    const home = entry("home", "home", { updatedAt: 12 });
    await singleton.repository.create({ entry: home, mediaReferences: [] });
    const singletonGroups = new EntryTrashGroupUseCases(
      { now: () => unixMilliseconds(1_000) },
      singleton.repository.trashGroups,
    );
    expect(
      await singletonGroups.review(editor, {
        action: "move",
        modelKey: contentModelKey("home"),
        selection: selection(home),
      }),
    ).toEqual({ status: "invalid" });

    await service.delete({ actor: admin, ...selection(post)[0]! });
    await service.delete({ actor: editor, ...selection(testimonial)[0]! });
    const retained = selection(post, testimonial).map((item) => ({
      ...item,
      expectedRevision: item.expectedRevision + 1,
    }));
    const restore = await groups.review(editor, { action: "restore", selection: retained });
    expect(restore).toMatchObject({
      status: "reviewed",
      review: {
        rows: [
          { title: "Post", modelKey: "posts", expectedRevision: 2 },
          { title: "Testimonial", modelKey: "testimonials", expectedRevision: 2 },
        ],
      },
    });
    if (restore.status !== "reviewed") throw new Error("Missing cross-model review.");
    expect(await groups.confirm(editor, confirmReview(restore.review, "restore"))).toMatchObject({
      status: "accepted",
    });
    const purge = await groups.review(admin, { action: "purge", selection: retained });
    if (purge.status !== "reviewed") throw new Error("Missing cross-model purge review.");
    const confirmation = confirmReview(purge.review, "purge");
    const { confirmation: _challenge, ...unchallenged } = confirmation;
    expect(await groups.confirm(admin, unchallenged)).toEqual({ status: "invalid" });
    expect(await groups.confirm(admin, confirmation)).toMatchObject({ status: "accepted" });
    expect(
      await sql.all("select id from content_entries where deleted_at is not null"),
    ).toHaveLength(2);
  },
);

contract(
  "Trash group review binds independent impact receipts, revisions and current authority",
  async (runtime, expect) => {
    const { groups, create, publish, save, repository } = await trashGroupFixture(runtime);
    const target = await create("target");
    const other = await create("other");
    await publish(target);
    const linkSource = await create("link", { url: `entry:${target.id}` });
    await publish(linkSource);
    const ref = await create("ref", { related: [target.id] });
    const move = {
      action: "move",
      modelKey: contentModelKey("posts"),
      selection: selection(target, other),
    } as const;

    expect(await groups.review(editor, move)).toEqual({ status: "forbidden" });
    const reviewed = await groups.review(admin, move);
    expect(reviewed).toMatchObject({
      status: "reviewed",
      review: {
        draftCount: 1,
        publishedCount: 1,
        rows: [
          {
            entryId: target.id,
            typedReferences: { draftUseCount: 1 },
            urlLinks: { publishedVisibleCount: 1 },
          },
          {
            entryId: other.id,
            typedReferences: { draftUseCount: 0 },
            urlLinks: { publishedVisibleCount: 0 },
          },
        ],
      },
    });
    if (reviewed.status !== "reviewed") throw new Error("Missing move review.");
    const input = confirmReview(reviewed.review, "move");
    const ack = input.acknowledgments![0]!;
    expect(
      await groups.confirm(admin, {
        ...input,
        acknowledgments: [{ entryId: target.id, publishedLinks: ack.publishedLinks! }],
      }),
    ).toEqual({ status: "invalid" });
    expect(
      await groups.confirm(admin, {
        ...input,
        acknowledgments: [{ entryId: target.id, draftReferences: ack.draftReferences! }],
      }),
    ).toEqual({ status: "invalid" });
    expect(await groups.confirm(editor, input)).toEqual({ status: "expired" });
    expect(await repository.load({ entryId: target.id })).toHaveProperty("published");
    await save(ref, {});
    expect(await groups.confirm(admin, input)).toEqual({ status: "stale" });
  },
);

contract(
  "Trash group admission replays after review expiry and isolates actor-scoped results",
  async (runtime, expect) => {
    const { groups, clock, create, setTime, reopen, sql } = await trashGroupFixture(runtime);
    const post = await create("post");
    const scope = {
      action: "move",
      modelKey: contentModelKey("posts"),
      selection: selection(post),
    } as const;
    const reviewed = await groups.review(editor, scope);
    const unused = await groups.review(editor, scope);
    if (reviewed.status !== "reviewed" || unused.status !== "reviewed")
      throw new Error("Missing review.");
    const input = confirmReview(reviewed.review, "recover");
    let fault = true;
    const interrupted = new EntryTrashGroupUseCases(
      clock,
      reopen({
        beforeMutation: (point) => {
          if (fault && point === "trash-group.items") throw new Error("admission fault");
        },
      }).trashGroups,
    );
    await expect(interrupted.confirm(editor, input)).rejects.toThrow();
    expect(await sql.all("select id from entry_trash_groups")).toEqual([]);
    fault = false;

    const [first, second] = await Promise.all([
      groups.confirm(editor, input),
      interrupted.confirm(editor, input),
    ]);
    expect([first.status, second.status].sort()).toEqual(["accepted", "replayed"]);
    if (!("groupId" in first) || !("groupId" in second)) throw new Error("Missing admission.");
    expect(first.groupId).toBe(second.groupId);
    setTime(reviewed.review.expiresAt);
    expect(await interrupted.confirm(editor, input)).toEqual({
      status: "replayed",
      groupId: first.groupId,
    });
    expect(await groups.confirm(editor, confirmReview(unused.review, "recover"))).toEqual({
      status: "key-conflict",
    });
    expect(await groups.confirm(editor, confirmReview(unused.review, "unused"))).toEqual({
      status: "expired",
    });
    expect(await interrupted.recover(editor, "recover")).toEqual({ groupId: first.groupId });
    expect(await groups.recover(admin, "recover")).toBeNull();
    expect(await groups.page(admin, first.groupId, { limit: 1 })).toBeNull();
    expect(await groups.page(editor, first.groupId, { limit: 1 })).toMatchObject({
      total: 1,
      counts: { pending: 1 },
      items: [{ entryId: post.id, status: "pending" }],
    });
    await sql.run("update user set disabled=1 where id=?", editor.id);
    expect(await groups.confirm(editor, input)).toEqual({ status: "forbidden" });
    expect(await groups.recover(editor, "recover")).toBeNull();
  },
);
