import { defineCollection, defineConfig } from "@lacecms/config";
import type { CollectionModelInput } from "@lacecms/config";
import { field, type BlockDefinition } from "@lacecms/content";
import { mediaId } from "@lacecms/domain";
import { retain } from "../entries/trash-fixture.js";
import {
  entry,
  registerContract,
  seedMedia,
  syncResolver,
  type RepositoryContractCase,
} from "../shared.js";
import { note, noteV1, noteV3, prepareNotes, syncEvidenceState, syncNotes } from "./fixtures.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);

function config(block: BlockDefinition, model: Partial<CollectionModelInput> = {}) {
  const collection: CollectionModelInput = {
    blocks: ["note"],
    fields: { cover: field.media(), thumbnail: field.media() },
    key: "posts",
    route: "/blog/:slug",
    version: 1,
    ...model,
  };
  return defineConfig({ blocks: [block], content: [defineCollection(collection)] });
}

contract(
  "evolves a retained draft and its projections under a renamed model",
  async (runtime, expect) => {
    const initial = await config(noteV1);
    const updated = await config(noteV3(), {
      key: "articles",
      label: "Articles",
      renamedFrom: "posts",
      version: 2,
      fields: {
        image: field.media({ renamedFrom: "cover" }),
        summary: field.text({ defaultValue: "New default" }),
      },
      removedFields: ["thumbnail"],
    });
    const { repository, sql } = await runtime.open({
      resolveModel: syncResolver([...initial.runtime.content, ...updated.runtime.content]),
    });
    await syncNotes(repository, initial, 10);
    await seedMedia(sql, "kept-media");
    await seedMedia(sql, "removed-media");
    const block = note("note-key", { body: "Saved note", image: "kept-media" });
    const draft = entry("retained", "posts", {
      blocks: [block],
      fields: { cover: "kept-media", thumbnail: "removed-media" },
      title: "Saved article",
      slug: "saved-article",
      updatedAt: 20,
    });
    await repository.create({
      entry: draft,
      mediaReferences: [
        { fieldPath: "cover", mediaId: mediaId("kept-media"), sourceKey: "$fields" },
        { fieldPath: "thumbnail", mediaId: mediaId("removed-media"), sourceKey: "$fields" },
        { fieldPath: "image", mediaId: mediaId("kept-media"), sourceKey: block.key },
      ],
    });
    await retain(sql, draft.id, 1, { purgeAt: 200 });
    const version = await repository.publishedContentVersion();
    const reviewed = await prepareNotes(repository, updated);
    expect(reviewed.plan).toMatchObject({
      isValid: true,
      operations: [
        {
          action: "rename",
          renamedFrom: "posts",
          evolution: {
            snapshots: { draft: 1, published: 0 },
            migrations: [{ blockType: "note", draft: 1, published: 0 }],
          },
        },
      ],
    });
    await expect(syncNotes(repository, updated, 120, reviewed)).resolves.toMatchObject({
      status: "applied",
      migrated: { blocks: 1, drafts: 1, published: 0 },
      targetVersion: version + 1,
    });
    expect(await repository.load({ entryId: draft.id })).toBeNull();
    expect(await repository.listTrash({ limit: 1 })).toMatchObject({
      total: 1,
      items: [
        {
          entryId: draft.id,
          modelKey: "articles",
          modelLabel: "Articles",
          revision: 2,
          title: draft.draft.title,
          deletedBy: { id: "admin" },
          deletedAt: 100,
          purgeAt: 200,
        },
      ],
    });
    expect(
      await sql.get(
        "select trash_sequence, draft_snapshot_id, published_snapshot_id from content_entries where id=?",
        draft.id,
      ),
    ).toEqual({
      trash_sequence: 1,
      draft_snapshot_id: draft.draft.id,
      published_snapshot_id: null,
    });
    const snapshot = await sql.get<{ fields_json: string; slug: string }>(
      "select fields_json, slug from content_snapshots where id=?",
      draft.draft.id,
    );
    expect(JSON.parse(snapshot!.fields_json)).toEqual({
      image: "kept-media",
      summary: "New default",
    });
    expect(snapshot?.slug).toBe("saved-article");
    expect(
      await sql.get(
        "select block_key, schema_version, data_json from content_blocks where snapshot_id=?",
        draft.draft.id,
      ),
    ).toEqual({
      block_key: "note-key",
      schema_version: 3,
      data_json: '{"cover":"kept-media","text":"Saved note"}',
    });
    expect(
      await sql.all(
        "select source_key, field_path, media_id from content_media_references where snapshot_id=? order by source_key",
        draft.draft.id,
      ),
    ).toEqual([
      { source_key: "$fields", field_path: "image", media_id: "kept-media" },
      { source_key: "note-key", field_path: "cover", media_id: "kept-media" },
    ]);
    expect(await repository.loadMediaCatalogItem("removed-media")).toMatchObject({ usageCount: 0 });
    await expect(syncNotes(repository, updated, 121)).resolves.toMatchObject({ status: "noop" });
  },
);

contract(
  "rejects stale retained draft plans and protects a Trash-only model until purge",
  async (runtime, expect) => {
    const initial = await config(noteV1);
    const relabel = await config(noteV1, { label: "Editorial articles" });
    const empty = await defineConfig({ content: [] });
    const { repository, reopen, sql } = await runtime.open({
      resolveModel: syncResolver(initial.runtime.content),
    });
    await syncNotes(repository, initial, 10);
    const draft = entry("retained", "posts", { updatedAt: 20 });
    await repository.create({ entry: draft, mediaReferences: [] });
    await retain(sql, draft.id);
    const reviewed = await prepareNotes(repository, relabel);
    expect(reviewed.storedModels).toMatchObject([
      {
        key: "posts",
        entryCount: 1,
        retainedEntryCount: 1,
        draftSnapshotCount: 1,
        publishedSnapshotCount: 0,
      },
    ]);

    // Simulate a competing draft migration between review and final apply.
    await sql.run("update content_snapshots set revision=revision+1 where id=?", draft.draft.id);
    const before = await syncEvidenceState(sql);
    await expect(syncNotes(repository, relabel, 120, reviewed)).rejects.toThrow(/stale/iu);
    expect(await syncEvidenceState(sql)).toEqual(before);
    await expect(syncNotes(repository, relabel, 121)).resolves.toMatchObject({
      status: "applied",
      targetVersion: before.version! + 1,
    });

    const withoutModel = reopen({ resolveModel: () => undefined });
    expect(await withoutModel.listTrash({ limit: 1 })).toMatchObject({
      items: [{ entryId: draft.id, modelLabel: "Editorial articles" }],
    });
    const blocked = await prepareNotes(withoutModel, empty);
    expect(blocked.plan).toMatchObject({
      isValid: false,
      operations: [{ action: "blocked-removal", stored: { retainedEntryCount: 1 } }],
      diagnostics: [
        {
          code: "REMOVAL_HAS_ENTRIES",
          modelKey: "posts",
          message: expect.stringContaining("Trash contains 1"),
        },
      ],
    });
    expect(blocked.report.text).toContain("Permanently delete those entries from Trash");
    await expect(syncNotes(withoutModel, empty, 122, blocked)).rejects.toThrow(/invalid/iu);

    // Exercise the physical cascade directly until the guarded purge command is available.
    await sql.run("delete from content_entries where id=? and deleted_at is not null", draft.id);
    expect(
      await sql.get("select id from content_snapshots where id=?", draft.draft.id),
    ).toBeUndefined();
    await expect(syncNotes(withoutModel, empty, 123)).resolves.toMatchObject({ status: "applied" });
    expect(await withoutModel.readConfigurationSyncState()).toEqual([]);
  },
);
