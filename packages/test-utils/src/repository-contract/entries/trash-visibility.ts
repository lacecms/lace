import type { ListContentEntriesInput } from "@lacecms/application";
import { publicationIdempotencyKey, publicationRequestFingerprint } from "@lacecms/application";
import { contentModelKey, unixMilliseconds } from "@lacecms/domain";
import { previewInput, previewManifest } from "../preview/fixtures.js";
import {
  admin,
  entry,
  publish,
  registerContract,
  resolveRoute,
  save,
  seedModels,
  seedUser,
} from "../shared.js";
import type { ContractSql, RepositoryContractCase } from "../shared.js";
import { lifecycleState, revertCommand, unpublishCommand } from "./fixtures.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
const modelKey = contentModelKey("posts");

/** Seed membership directly until the move command is implemented. */
async function retain(sql: ContractSql, entryId: string, sequence = 1) {
  await sql.run("update entry_trash_state set version=? where singleton_key=1", sequence);
  await sql.run(
    `update content_entries set deleted_at=100, deleted_by='admin', trash_sequence=?, published_snapshot_id=null where id=?`,
    sequence,
    entryId,
  );
}

contract(
  "excludes Trash from active entry pages, anchors, lookups, and exports",
  async (runtime, expect) => {
    const { repository, sql } = await runtime.open({ resolveModel: resolveRoute });
    await seedModels(sql, "posts", "testimonials");
    const retained = entry("retained", "posts", {
      fields: { rank: "a" },
      slug: "shared-slug",
      title: "A matching draft",
      updatedAt: 30,
    });
    const older = entry("older", "posts", {
      fields: { rank: "b" },
      slug: "older",
      title: "B matching draft",
      updatedAt: 20,
    });
    const oldest = entry("oldest", "posts", {
      fields: { rank: "c" },
      slug: "shared-slug",
      title: "C matching draft",
      updatedAt: 10,
    });
    for (const draft of [retained, older, oldest])
      await repository.create({ entry: draft, mediaReferences: [] });

    const base = { modelKey, listFields: [], limit: 2, sort: "-updatedAt" } as const;
    const stringSort: ListContentEntriesInput = {
      ...base,
      limit: 1,
      sort: "field:rank",
      query: {
        filters: [],
        filterableFields: [],
        searchableFields: [],
        sortableFields: [{ key: "rank", type: "text" }],
      },
    };
    const first = await repository.list(stringSort);
    expect(first.items.map(({ id }) => id)).toEqual([retained.id]);
    expect(first.nextCursor).toBeDefined();
    await retain(sql, retained.id);

    const page = await repository.list({ ...base, q: "matching", status: "draft" });
    expect(page.items.map(({ id }) => id)).toEqual([older.id, oldest.id]);
    expect(page.totals).toEqual({ all: 2, draft: 2, published: 0, changed: 0 });
    expect(page.nextCursor).toBeUndefined();
    await expect(
      repository.list({ ...stringSort, after: first.nextCursor! }),
    ).rejects.toMatchObject({
      code: "CONTENT_INVALID_STATE",
      pointer: "/after",
    });

    const lookup = { entryId: retained.id };
    for (const result of await Promise.all([
      repository.load(lookup),
      repository.loadDraft(lookup),
      repository.loadDraftForEdit(lookup),
      repository.loadPublished(lookup),
    ]))
      expect(result).toBeNull();
    const slugMatch = await repository.list({ ...base, slug: "shared-slug" });
    expect(slugMatch.items.map(({ id }) => id)).toEqual([oldest.id]);
    expect(slugMatch.totals.all).toBe(1);

    const picker = { modelKey, limit: 2 };
    expect((await repository.listLinkTargets(picker)).items.map(({ id }) => id)).toEqual([
      older.id,
      oldest.id,
    ]);
    expect((await repository.listReferenceTargets(picker)).items.map(({ id }) => id)).toEqual([
      older.id,
      oldest.id,
    ]);
    const missing = { [retained.id]: { id: retained.id, state: "missing" } };
    expect(await repository.resolveLinkTargets([retained.id])).toEqual(missing);
    expect(await repository.resolveReferenceTargets([retained.id])).toEqual(missing);
    await expect(
      repository.saveCompleteDraft({
        ...save(older.id, 1, 101, { fields: { related: retained.id } }),
        entryReferences: {
          modelKey,
          structureHash: "structure",
          references: [
            {
              purpose: "reference",
              models: [modelKey],
              targetId: retained.id,
              sourceKey: "$fields",
              area: "fields",
              pointer: "/related",
              delivered: true,
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ issues: [{ code: "reference_target_missing" }] });

    const record = entry("retained-record", "testimonials", { updatedAt: 1 });
    await repository.create({ entry: record, mediaReferences: [] });
    await repository.publish(publish(record.id, 1, 50));
    await retain(sql, record.id, 2);
    await repository.publish(publish(oldest.id, 1, 51));
    expect(
      (await repository.listPublic({ modelKey, limit: 2 })).items.map(({ entry }) => entry.id),
    ).toEqual([oldest.id]);
    expect(
      (await repository.listPublicRecords({ modelKey: record.model.key, limit: 2 })).items,
    ).toEqual([]);
    const exported = await repository.exportBuildContentPage({ limit: 2 });
    expect(exported.entries.map(({ entry }) => entry.id)).toEqual([oldest.id]);
    expect(exported.records).toEqual([]);
  },
);

contract(
  "rejects ordinary writes and preview capture for a retained entry",
  async (runtime, expect) => {
    const { repository, sql } = await runtime.open({ resolveModel: resolveRoute });
    await seedModels(sql, "posts");
    const draft = entry("retained", "posts", { slug: "retained", updatedAt: 1 });
    await repository.create({ entry: draft, mediaReferences: [] });
    await repository.publish(publish(draft.id, 1, 2, "old-publication"));
    const unpublish = {
      ...unpublishCommand(draft.id, "old-publication", 3),
      idempotency: {
        actorId: admin.id,
        key: publicationIdempotencyKey("unpublish-request"),
        fingerprint: publicationRequestFingerprint("unpublish-fingerprint"),
      },
    };
    await repository.unpublish(unpublish);
    expect(await repository.unpublish(unpublish)).toMatchObject({ outcome: "replayed" });
    const prior = await previewInput(repository, draft, "prior-preview");
    expect((await repository.preview.admitPreview(prior)).kind).toBe("admitted");
    const stale = await previewInput(repository, draft, "stale-preview");
    await retain(sql, draft.id);
    const before = await lifecycleState(sql);

    // An import that matched this slug before retention still sends a guarded draft save.
    const replacement = entry(draft.id, "posts", {
      title: "Overwritten",
      slug: "retained",
      updatedAt: 101,
    });
    await expect(
      repository.create({ entry: replacement, mediaReferences: [] }),
    ).rejects.toMatchObject({
      code: "CONTENT_INVALID_STATE",
    });
    await expect(
      repository.create({
        entry: entry("duplicate", "posts", { updatedAt: 101, slug: "duplicate" }),
        mediaReferences: [],
        duplicateOf: { entryId: draft.id, expectedRevision: 1 },
      }),
    ).rejects.toMatchObject({ code: "CONTENT_INVALID_STATE" });
    for (const command of [
      () => repository.saveCompleteDraft(save(draft.id, 1, 101)),
      () => repository.revertDraft(revertCommand(draft.id, 1, "old-publication")),
      () => repository.publish(publish(draft.id, 1, 101)),
      () => repository.unpublish(unpublish),
      () =>
        repository.delete({
          entryId: draft.id,
          expectedRevision: 1,
          deletedAt: unixMilliseconds(101),
          deletedBy: admin,
          events: [],
        }),
    ])
      await expect(command()).rejects.toMatchObject({ code: "CONTENT_INVALID_STATE" });

    expect(await repository.preview.admitPreview(stale)).toEqual({
      kind: "rejected",
      reason: "PREVIEW_REVISION_CONFLICT",
    });
    expect(await repository.preview.findPreviewRequest(prior)).toEqual({
      kind: "rejected",
      reason: "PREVIEW_INELIGIBLE",
    });
    expect(await repository.preview.currentPreview(draft.id, unixMilliseconds(101))).toBeNull();
    expect(await repository.preview.capturedPreviewTarget(prior.id)).toBeNull();
    expect(
      await repository.preview.sealPreviewInput(prior.id, previewManifest, unixMilliseconds(101)),
    ).toBe(false);
    expect(await lifecycleState(sql)).toEqual(before);
    const fresh = entry("new-entry", "posts", {
      title: "Imported",
      slug: "retained",
      updatedAt: 102,
    });
    await repository.create({ entry: fresh, mediaReferences: [] });
    const matches = await repository.list({
      modelKey,
      slug: "retained",
      sort: "-updatedAt",
      listFields: [],
      limit: 2,
    });
    expect(matches.items.map(({ id }) => id)).toEqual([fresh.id]);
    expect(
      await sql.get("select revision, title from content_snapshots where id=?", draft.draft.id),
    ).toEqual({ revision: 1, title: draft.draft.title });
  },
);

contract(
  "fences queued publication at Trash membership and the restored revision",
  async (runtime, expect) => {
    const { repository, sql } = await runtime.open({ resolveModel: resolveRoute });
    await seedModels(sql, "posts");
    await seedUser(sql, admin.id, "Admin", "admin@lace.test");
    await sql.run("update user set role='admin' where id=?", admin.id);
    const drafts = ["retained", "restored"].map((id) =>
      entry(id, "posts", { updatedAt: 1, slug: id, title: `Title of ${id}` }),
    );
    for (const draft of drafts) await repository.create({ entry: draft, mediaReferences: [] });
    const groups = repository.publicationGroups;
    const selection = drafts.map(({ id }) => ({ entryId: id, revision: 1 }));
    const admission = { actorId: admin.id, modelKey, requestKey: "queued", selection };
    const accepted = await groups.admit(admission, 2);
    if (accepted.kind !== "accepted") throw Error("Expected a publication group.");
    const lease = await groups.claim(accepted.groupId, 3);
    if (!lease) throw Error("Expected a publication lease.");

    await retain(sql, drafts[0]!.id);
    await retain(sql, drafts[1]!.id, 2);
    await sql.run("update content_snapshots set revision=3 where id=?", drafts[1]!.draft.id);
    await sql.run(
      "update content_entries set deleted_at=null, deleted_by=null, trash_sequence=null where id=?",
      drafts[1]!.id,
    );
    await sql.run("update entry_trash_state set version=3 where singleton_key=1");

    for (const [index, draft] of drafts.entries()) {
      const command = { ...publish(draft.id, 1, 101), publishedBy: admin };
      expect(
        await groups.publish(
          lease,
          {
            entry: draft,
            command,
            structureHash: "structure",
            projectionHash: "projection",
          },
          101,
        ),
      ).toBe(false);
      expect(await groups.settle(lease, selection[index]!, 102)).toBe("failed");
    }
    const page = await groups.page(accepted.groupId, admin.id, modelKey, -1, 10, 102);
    expect(page?.items.map(({ reason }) => reason)).toEqual([
      "ENTRY_MISSING",
      "CONTENT_REVISION_CONFLICT",
    ]);
    expect(await repository.publishedContentVersion()).toBe(0);
    expect(await sql.all("select * from outbox_events")).toEqual([]);

    const after = await groups.admit(
      { ...admission, requestKey: "already-retained", selection: selection.slice(0, 1) },
      103,
    );
    if (after.kind !== "accepted") throw Error("Expected a missing member result.");
    expect(
      (await groups.page(after.groupId, admin.id, modelKey, -1, 10, 103))?.items,
    ).toMatchObject([{ entryId: drafts[0]!.id, label: drafts[0]!.id, reason: "ENTRY_MISSING" }]);
  },
);
