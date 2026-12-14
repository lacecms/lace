import { siteBuildEvent, type MoveToTrashCommand } from "@lacecms/application";
import {
  contentSnapshotId,
  mediaId,
  unixMilliseconds,
  type Actor,
  type ContentEntry,
} from "@lacecms/domain";
import { beginPreview, previewInput, previewOutput } from "../preview/fixtures.js";
import {
  admin,
  editor,
  entry,
  heroBlock,
  publish,
  registerContract,
  resolveRoute,
  seedModels,
  seedSessionActor,
  type ContractSql,
  type RepositoryContractCase,
} from "../shared.js";
import {
  blockReference,
  changedPost,
  lifecycleState,
  seedPublishedLifecycle,
  seoReference,
} from "./fixtures.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const deletedAt = unixMilliseconds(200);
const purgeAt = unixMilliseconds(deletedAt + 7 * 86_400_000);

function move(entry: ContentEntry, actor: Actor, deadline = purgeAt): MoveToTrashCommand {
  const publishedSnapshotId = entry.published?.id ?? null;
  return {
    entryId: entry.id,
    expectedRevision: entry.draft.revision,
    expectedPublishedSnapshotId: publishedSnapshotId,
    deletedAt,
    deletedBy: actor,
    purgeAt: deadline,
    events:
      publishedSnapshotId === null
        ? []
        : [
            siteBuildEvent({
              reason: "publication",
              requestedAt: deletedAt,
              requestedBy: actor.id,
              publishedSnapshotId,
            }),
          ],
  };
}

async function moveState(sql: ContractSql) {
  return {
    ...(await lifecycleState(sql)),
    membership: await sql.get("select version from entry_trash_state where singleton_key=1"),
    graph: await sql.get("select revision from content_link_state where singleton_key=1"),
    previews: await sql.all("select id, state, ended_at from preview_generations order by id"),
  };
}

contract(
  "moves a changed publication to Trash atomically and keeps only its saved draft",
  async (runtime, expect) => {
    const { repository, reopen, sql } = await runtime.open({ resolveModel: resolveRoute });
    await seedPublishedLifecycle(repository, sql);
    await seedSessionActor(sql, admin);
    const changed = changedPost("post", 30);
    await repository.saveCompleteDraft({
      ...changed,
      mutation: {
        ...changed.mutation,
        blocks: [
          ...changed.mutation.blocks,
          { ...heroBlock("hidden", "media-2", "Hidden", "hero", 3000), hidden: true },
        ],
        seo: { title: "Saved SEO", image: mediaId("media-2") },
        mediaReferences: [
          ...changed.mutation.mediaReferences,
          blockReference("media-2", "hidden"),
          seoReference("media-2"),
        ],
      },
    });
    const saved = (await repository.load({ entryId: changed.entryId }))!;
    const { claim } = await beginPreview(repository, saved, "prior");
    await repository.preview.claimPreview(claim);
    expect(
      await repository.preview.finalizePreview({
        ...claim,
        output: previewOutput,
        now: unixMilliseconds(130),
        media: [],
      }),
    ).toBe(true);

    const command = move(saved, admin);
    const before = await moveState(sql);
    const version = await repository.publishedContentVersion();
    const draft = (await sql.get("select * from content_snapshots where id=?", saved.draft.id))!;
    const blocks = await sql.all(
      "select * from content_blocks where snapshot_id=? order by position",
      saved.draft.id,
    );
    const refs = await sql.all(
      "select * from content_media_references where snapshot_id=? order by 2,3",
      saved.draft.id,
    );
    for (const failAt of ["trash.draft", "delete.snapshot", "preview.invalidate"]) {
      const failing = reopen({
        beforeMutation(checkpoint) {
          if (checkpoint === failAt) throw new Error("Injected Trash move failure");
        },
      });
      await expect(failing.moveToTrash(command)).rejects.toThrow();
      expect(await moveState(sql)).toEqual(before);
      expect(await repository.loadPublic("/blog/post")).not.toBeNull();
      expect(await repository.preview.readyPreview(claim.id, unixMilliseconds(150))).toEqual(
        previewOutput,
      );
    }
    await expect(repository.moveToTrash({ ...command, expectedRevision: 1 })).resolves.toEqual({
      status: "stale",
    });
    expect(await moveState(sql)).toEqual(before);

    expect(await repository.moveToTrash(command)).toMatchObject({
      status: "moved",
      revision: 3,
      build: { targetVersion: version + 1, coalesced: true },
    });
    expect(await repository.moveToTrash(command)).toEqual({ status: "missing" });
    expect(await repository.load({ entryId: saved.id })).toBeNull();
    expect(await repository.loadPublic("/blog/post")).toBeNull();
    expect(await repository.preview.readyPreview(claim.id, unixMilliseconds(201))).toBeNull();
    expect(await repository.preview.currentPreview(saved.id, unixMilliseconds(201))).toBeNull();
    expect(
      await sql.get("select state, ended_at from preview_generations where id=?", claim.id),
    ).toEqual({ state: "invalidated", ended_at: deletedAt });
    expect(await repository.listTrash({ limit: 1 })).toMatchObject({
      total: 1,
      items: [{ entryId: saved.id, title: "Changed", revision: 3, deletedAt, purgeAt }],
    });
    expect(await sql.get("select version from entry_trash_state")).toEqual({ version: 1 });
    expect(
      await sql.get(
        "select draft_snapshot_id, published_snapshot_id, trash_sequence from content_entries where id=?",
        saved.id,
      ),
    ).toEqual({
      draft_snapshot_id: saved.draft.id,
      published_snapshot_id: null,
      trash_sequence: 1,
    });
    expect(await sql.get("select * from content_snapshots where id=?", saved.draft.id)).toEqual({
      ...draft,
      revision: 3,
    });
    expect(
      await sql.all(
        "select * from content_blocks where snapshot_id=? order by position",
        saved.draft.id,
      ),
    ).toEqual(blocks);
    expect(
      await sql.all(
        "select * from content_media_references where snapshot_id=? order by 2,3",
        saved.draft.id,
      ),
    ).toEqual(refs);
    for (const table of ["content_blocks", "content_media_references", "content_snapshots"]) {
      const column = table === "content_snapshots" ? "id" : "snapshot_id";
      expect(
        await sql.all(`select * from ${table} where ${column}=?`, saved.published!.id),
      ).toEqual([]);
    }
    const outbox = await sql.all<{ payload_json: string }>(
      "select payload_json from outbox_events",
    );
    expect(outbox).toHaveLength(1);
    expect(JSON.parse(outbox[0]!.payload_json)).toMatchObject({
      reason: "publication",
      requestedBy: admin.id,
      requestedAt: deletedAt,
      publishedSnapshotId: saved.published!.id,
      targetVersion: version + 1,
    });
  },
);

contract(
  "moves draft-only and route-less entries with current authority and separate membership",
  async (runtime, expect) => {
    const { repository, sql } = await runtime.open({ resolveModel: resolveRoute });
    await seedModels(sql, "posts", "testimonials", "home");
    await seedSessionActor(sql, admin);
    await seedSessionActor(sql, editor);
    const draft = entry("draft", "posts", { slug: "draft", updatedAt: 1 });
    const record = entry("review", "testimonials", { fields: { quote: "Saved" }, updatedAt: 2 });
    const page = entry("home", "home", { updatedAt: 1 });
    for (const candidate of [draft, record, page])
      await repository.create({ entry: candidate, mediaReferences: [] });
    const pending = await previewInput(repository, draft, "pending");
    expect((await repository.preview.admitPreview(pending)).kind).toBe("admitted");
    const commands = {
      draft: { ...move(draft, editor), purgeAt: null },
      singleton: move(page, admin),
    };
    await expect(repository.moveToTrash(commands.singleton)).rejects.toMatchObject({
      code: "CONTENT_PAGE_SINGLETON",
    });
    await sql.run("update user set disabled=1 where id=?", editor.id);
    expect(await repository.moveToTrash(commands.draft)).toEqual({ status: "forbidden" });
    expect(await repository.load({ entryId: draft.id })).not.toBeNull();
    await sql.run("update user set disabled=0 where id=?", editor.id);
    expect(await repository.moveToTrash(commands.draft)).toEqual({
      status: "moved",
      revision: 2,
      build: null,
    });
    expect(await repository.publishedContentVersion()).toBe(0);
    expect(await sql.all("select * from outbox_events")).toEqual([]);
    expect(await repository.preview.currentPreview(draft.id, unixMilliseconds(201))).toBeNull();
    expect(
      await sql.get("select state, ended_at from preview_generations where id=?", pending.id),
    ).toEqual({ state: "invalidated", ended_at: deletedAt });

    await repository.publish(publish(record.id, 1, 150, "review-published"));
    const published = (await repository.load({ entryId: record.id }))!;
    const remove = move(published, admin);
    const before = await moveState(sql);
    await sql.run("update user set role='editor' where id=?", admin.id);
    expect(await repository.moveToTrash(remove)).toEqual({ status: "forbidden" });
    expect(await moveState(sql)).toEqual(before);
    await sql.run("update user set role='admin' where id=?", admin.id);
    const staleSnapshotId = contentSnapshotId("different-publication");
    expect(
      await repository.moveToTrash({
        ...remove,
        expectedPublishedSnapshotId: staleSnapshotId,
        events: [
          siteBuildEvent({
            reason: "publication",
            requestedAt: deletedAt,
            requestedBy: admin.id,
            publishedSnapshotId: staleSnapshotId,
          }),
        ],
      }),
    ).toEqual({ status: "stale" });
    expect(await moveState(sql)).toEqual(before);
    expect(
      (await repository.listPublicRecords({ modelKey: record.model.key, limit: 1 })).items,
    ).toHaveLength(1);
    expect(await repository.moveToTrash(remove)).toMatchObject({
      status: "moved",
      revision: 2,
      build: { targetVersion: 2 },
    });
    expect(
      (await repository.listPublicRecords({ modelKey: record.model.key, limit: 1 })).items,
    ).toEqual([]);
    expect((await repository.exportBuildContentPage({ limit: 10 })).records).toEqual([]);
    expect(
      await sql.all(
        "select id, deleted_at, trash_sequence, purge_at from content_entries where deleted_at is not null order by trash_sequence",
      ),
    ).toEqual([
      { id: draft.id, deleted_at: deletedAt, trash_sequence: 1, purge_at: null },
      { id: record.id, deleted_at: deletedAt, trash_sequence: 2, purge_at: purgeAt },
    ]);
    expect(await sql.get("select slug from content_snapshots where id=?", record.draft.id)).toEqual(
      { slug: null },
    );
  },
);
