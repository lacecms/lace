import { EntryTrashUseCases, TrashExpiryUseCases } from "@lacecms/application";
import { contentEntryId, unixMilliseconds } from "@lacecms/domain";
import type { ContentEntry } from "@lacecms/domain";
import {
  admin,
  editor,
  entry,
  heroEntry,
  publish,
  references,
  registerContract,
  resolveRoute,
  seedMedia,
  seedModels,
  seedSessionActor,
} from "../shared.js";
import type { ContractSql, RepositoryContractCase, RepositoryContractRuntime } from "../shared.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const movedAt = unixMilliseconds(100);
const baseline = {
  kind: "collection",
  version: 1,
  structureHash: "structure",
  projectionHash: "projection",
} as const;

async function setup(runtime: RepositoryContractRuntime) {
  const harness = await runtime.open({
    resolveModel: resolveRoute,
    resolveTrashModel: () => baseline,
  });
  const { repository, sql } = harness;
  await seedModels(sql, "posts", "testimonials");
  await seedSessionActor(sql, admin);
  await seedSessionActor(sql, editor);
  let time = movedAt;
  const clock = { now: () => time };
  const setTime = (now: number) => {
    time = unixMilliseconds(now);
  };
  const trash = (retentionDays: number | null = 7) =>
    new EntryTrashUseCases({
      activeEntries: repository,
      trash: repository,
      clock,
      retention: { retentionDays },
    });
  const expiry = (retentionDays: number | null = 7) =>
    new TrashExpiryUseCases(clock, { retentionDays }, repository);
  return { ...harness, trash, expiry, setTime };
}

function identity(entry: ContentEntry, offset = 1) {
  return { entryId: entry.id, expectedRevision: entry.draft.revision + offset };
}

async function workState(sql: ContractSql) {
  return {
    publicState: await sql.all("select * from published_state"),
    routes: await sql.all("select * from published_routes order by path"),
    outbox: await sql.all("select * from outbox_events order by id"),
    builds: await sql.all("select * from site_builds order by id"),
  };
}

contract(
  "restores a Trash draft with its original authorship, blocks and occupied slug",
  async (runtime, expect) => {
    const { repository, sql, trash, reopen } = await setup(runtime);
    await seedMedia(sql, "media-1");
    const post = heroEntry("post", "posts", 10, "Original");
    await repository.create({ entry: post, mediaReferences: references("post-block") });
    await repository.publish(publish(post.id, 1, 20));
    expect(await trash().move(admin, identity(post, 0))).toMatchObject({
      status: "moved",
      revision: 2,
    });

    const owner = entry("new-owner", "posts", { slug: post.draft.slug!, updatedAt: 110 });
    await repository.create({ entry: owner, mediaReferences: [] });
    await repository.publish(publish(owner.id, 1, 120));
    const before = await workState(sql);
    const restore = { ...identity(post), restoredBy: admin, restoredAt: unixMilliseconds(150) };
    expect(await reopen({ resolveTrashModel: () => undefined }).restoreTrashEntry(restore)).toEqual(
      { status: "incompatible-model" },
    );
    expect(
      await reopen({
        resolveTrashModel: () => ({ ...baseline, structureHash: "new" }),
      }).restoreTrashEntry(restore),
    ).toEqual({ status: "incompatible-model" });

    const failing = reopen({
      beforeMutation(checkpoint) {
        if (checkpoint === "restore.entry") throw new Error("Injected Trash restore failure");
      },
    });
    await expect(failing.restoreTrashEntry(restore)).rejects.toMatchObject({
      code: "CONTENT_INVALID_STATE",
    });
    expect(await repository.listTrash({ limit: 1 })).toMatchObject({
      total: 1,
      items: [{ revision: 2 }],
    });
    expect(await sql.get("select version from entry_trash_state")).toEqual({ version: 1 });

    const restored = { ...post, draft: { ...post.draft, revision: 3 } };
    expect(await repository.restoreTrashEntry(restore)).toEqual({
      status: "restored",
      entry: restored,
      warnings: [],
    });
    expect(await repository.load({ entryId: post.id })).toEqual(restored);
    expect(
      await sql.get(
        "select deleted_at,deleted_by,purge_at,trash_sequence,updated_at from content_entries where id=?",
        post.id,
      ),
    ).toEqual({
      deleted_at: null,
      deleted_by: null,
      purge_at: null,
      trash_sequence: null,
      updated_at: 150,
    });
    expect(await sql.get("select version from entry_trash_state")).toEqual({ version: 2 });
    expect(await repository.loadPublic("/blog/post")).toMatchObject({ entry: { id: owner.id } });
    expect(await workState(sql)).toEqual(before);
    await expect(repository.publish(publish(post.id, 3, 160))).rejects.toMatchObject({
      code: "CONTENT_ROUTE_CONFLICT",
    });
  },
);

contract(
  "guards Trash Undo, manual purge and due purge across moves in the same clock tick",
  async (runtime, expect) => {
    const { repository, sql, trash, expiry, setTime } = await setup(runtime);
    const post = entry("record", "testimonials", {
      title: "Saved",
      updatedAt: 1,
      updatedBy: admin,
    });
    const manual = { ...identity(post), confirmation: post.draft.title };
    await repository.create({ entry: post, mediaReferences: [] });
    await trash().move(admin, identity(post, 0));
    const deadline = movedAt + 7 * 86_400_000;
    setTime(deadline);
    const [first] = await expiry().due(1);
    expect(first).toEqual({ ...identity(post), purgeAt: deadline });
    expect(await expiry(null).due(1)).toEqual([]);
    expect(await expiry(null).purge(first!)).toBe("skipped");
    setTime(movedAt);
    expect(await trash().restore(editor, identity(post))).toMatchObject({
      status: "restored",
      entry: { draft: { revision: 3, updatedBy: admin } },
    });
    expect(await trash().move(admin, identity(post, 2))).toMatchObject({
      status: "moved",
      revision: 4,
    });
    setTime(deadline);
    expect(await trash().restore(editor, identity(post))).toEqual({ status: "stale" });
    expect(await trash().purge(admin, manual)).toEqual({ status: "stale" });
    expect(await expiry().purge(first!)).toBe("skipped");

    const [latest] = await expiry().due(1);
    expect(latest).toEqual({ ...identity(post, 3), purgeAt: deadline });
    expect(
      await repository.purgeDueTrashEntry({
        ...latest!,
        purgeAt: unixMilliseconds(deadline - 1),
        now: unixMilliseconds(deadline),
      }),
    ).toBe("skipped");
    expect(
      await repository.purgeDueTrashEntry({ ...latest!, now: unixMilliseconds(deadline - 1) }),
    ).toBe("skipped");
    const [restored, expired] = await Promise.all([
      trash().restore(editor, identity(post, 3)),
      expiry().purge(latest!),
    ]);
    if (restored.status === "restored") {
      expect(expired).toBe("skipped");
      expect(await repository.load({ entryId: post.id })).toEqual(restored.entry);
    } else {
      expect(expired).toBe("purged");
      expect(restored).toEqual({ status: "missing" });
      expect(await repository.load({ entryId: post.id })).toBeNull();
    }
    expect(await expiry().purge(latest!)).toBe("skipped");
    expect(await sql.get("select version from entry_trash_state")).toEqual({ version: 4 });
    expect(await repository.publishedContentVersion()).toBe(0);
    expect(await sql.all("select * from outbox_events")).toEqual([]);
  },
);

contract(
  "permanently purges only the confirmed Trash draft and its owned rows",
  async (runtime, expect) => {
    const { repository, sql, trash, expiry, reopen, setTime } = await setup(runtime);
    await seedMedia(sql, "media-1");
    const post = heroEntry("trashed", "posts", 10, "Keep Spacing");
    const source = entry("source", "posts", { updatedAt: 10, fields: { related: post.id } });
    await repository.create({ entry: post, mediaReferences: references("trashed-block") });
    await repository.create({ entry: source, mediaReferences: [] });
    await trash(null).move(admin, identity(post, 0));
    await sql.run(
      "insert into content_entry_link_references values (?, '$fields', 'fields', '/related', ?, 1, 'reference')",
      source.draft.id,
      post.id,
    );
    await sql.run(
      "insert into content_entry_link_references values (?, '$fields', 'fields', '/outgoing', ?, 1, 'url')",
      post.draft.id,
      source.id,
    );
    setTime(movedAt + 100 * 86_400_000);
    expect(await expiry().due(10)).toEqual([]);
    const command = {
      ...identity(post),
      purgedBy: admin,
      purgedAt: unixMilliseconds(300),
      confirmation: post.draft.title,
    };
    expect(await repository.purgeTrashEntry({ ...command, confirmation: "keep spacing" })).toEqual({
      status: "confirmation-mismatch",
    });
    await sql.run("update user set role='editor' where id=?", admin.id);
    expect(await repository.purgeTrashEntry(command)).toEqual({ status: "forbidden" });
    await sql.run("update user set role='admin' where id=?", admin.id);
    const failing = reopen({
      beforeMutation(checkpoint) {
        if (checkpoint === "purge.entry") throw new Error("Injected Trash purge failure");
      },
    });
    const owned = async () => ({
      snapshot: await sql.all("select * from content_snapshots where id=?", post.draft.id),
      blocks: await sql.all("select * from content_blocks where snapshot_id=?", post.draft.id),
      media: await sql.all(
        "select * from content_media_references where snapshot_id=?",
        post.draft.id,
      ),
      links: await sql.all(
        "select * from content_entry_link_references where snapshot_id=?",
        post.draft.id,
      ),
    });
    const retained = await owned();
    await expect(failing.purgeTrashEntry(command)).rejects.toMatchObject({
      code: "CONTENT_INVALID_STATE",
    });
    expect(await owned()).toEqual(retained);
    expect(await sql.get("select version from entry_trash_state")).toEqual({ version: 1 });
    const noRuntimeModel = reopen({ resolveTrashModel: () => undefined });
    expect(await noRuntimeModel.purgeTrashEntry(command)).toEqual({ status: "purged" });
    expect(await owned()).toEqual({ snapshot: [], blocks: [], media: [], links: [] });
    expect(await repository.purgeTrashEntry(command)).toEqual({ status: "missing" });
    expect(await repository.load({ entryId: source.id })).toMatchObject({
      draft: { revision: 1, fields: { related: post.id } },
    });
    expect(
      await sql.get(
        "select target_entry_id from content_entry_link_references where snapshot_id=?",
        source.draft.id,
      ),
    ).toEqual({ target_entry_id: post.id });
    expect(await sql.get("select status from media where id='media-1'")).toEqual({
      status: "active",
    });
    expect(await sql.get("select version from entry_trash_state")).toEqual({ version: 2 });
    expect(await repository.publishedContentVersion()).toBe(0);
    expect(await sql.all("select * from outbox_events")).toEqual([]);
  },
);

contract(
  "checks the saved Trash reference graph and reports unavailable draft locations on restore",
  async (runtime, expect) => {
    const { repository, sql, trash } = await setup(runtime);
    const target = entry("target", "testimonials", { updatedAt: 10 });
    const source = entry("source", "posts", { updatedAt: 10, fields: { related: [target.id] } });
    for (const candidate of [target, source]) {
      await repository.create({ entry: candidate, mediaReferences: [] });
      await trash().move(admin, identity(candidate, 0));
    }
    const addReference = (snapshot: string, path: string, targetId: string) =>
      sql.run(
        "insert into content_entry_link_references values (?, '$fields', 'fields', ?, ?, 1, 'reference')",
        snapshot,
        path,
        targetId,
      );
    await addReference(source.draft.id, "/related/0", target.id);
    await addReference(target.draft.id, "/other", source.id);
    expect(await trash().restore(editor, identity(source))).toEqual({ status: "invalid-graph" });
    await sql.run("delete from content_entry_link_references where snapshot_id=?", target.draft.id);
    await sql.run("update user set disabled=1 where id=?", editor.id);
    expect(await trash().restore(editor, identity(source))).toEqual({ status: "forbidden" });
    await sql.run("update user set disabled=0 where id=?", editor.id);
    expect(await trash().restore(editor, identity(source))).toMatchObject({
      status: "restored",
      entry: { draft: { fields: { related: [target.id] } } },
      warnings: [
        { path: "/fields/related/0", targetId: target.id, reason: "unavailable-reference" },
      ],
    });
    expect(await repository.load({ entryId: contentEntryId("target") })).toBeNull();
  },
);
