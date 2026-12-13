import { ContentReferenceUseCases, PreviewAdmissionService } from "@lacecms/application";
import type { ConfigurationSyncReferenceCheck } from "@lacecms/application";
import { blockKey, unixMilliseconds } from "@lacecms/domain";
import type { ContentEntry } from "@lacecms/domain";
import { viewer } from "../../fixtures/actors.js";
import { admin, editor, registerContract, seedSessionActor, sequence } from "../shared.js";
import type { RepositoryContractCase, RepositoryContractRuntime } from "../shared.js";
import { openReferenceFixture } from "./entry-references.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);

async function setup(runtime: RepositoryContractRuntime) {
  const fixture = await openReferenceFixture(runtime);
  const { config, repository, service, sql } = fixture;
  await seedSessionActor(sql, admin);
  await seedSessionActor(sql, editor);
  const clock = { now: () => unixMilliseconds(100) };
  const references = new ContentReferenceUseCases(repository);
  const preview = new PreviewAdmissionService({
    clock,
    config: config.runtime,
    content: repository,
    idGenerator: { next: sequence("trash-preview") },
    media: repository,
    preview: repository.preview,
    source: { commit: "a".repeat(40), executor: "fixture" },
  });
  const query = (target: ContentEntry) => ({
    targetId: target.id,
    action: "delete" as const,
    limit: 10,
  });
  const move = async (target: ContentEntry) => {
    const ref = await references.impact(editor, query(target));
    await service.delete({
      actor: editor,
      entryId: target.id,
      expectedRevision: target.draft.revision,
      ...(ref.receipt === undefined
        ? {}
        : { referenceImpact: { receipt: ref.receipt, acknowledgeDraftReferences: true } }),
    });
  };
  const restore = (target: ContentEntry) =>
    repository.restoreTrashEntry({
      entryId: target.id,
      expectedRevision: target.draft.revision + 1,
      restoredBy: editor,
      restoredAt: clock.now(),
    });
  const previewDraft = (source: ContentEntry, idempotencyKey: string) =>
    preview.create(editor, {
      entryId: source.id,
      expectedRevision: source.draft.revision,
      idempotencyKey,
    });
  return { ...fixture, move, restore, query, references, previewDraft };
}

contract(
  "retains saved references through Trash and reconnects them on restore without a source edit",
  async (runtime, expect) => {
    const { repository, create, save, publish, rows, move, restore, references, previewDraft } =
      await setup(runtime);
    const target = await create("target");
    const another = await create("another");
    const source = await create("source", { related: [target.id, another.id] });
    const initial = await rows(source);
    await move(target);
    expect(await rows(source)).toEqual(initial);
    expect(await repository.load({ entryId: source.id })).toEqual(source);
    expect(
      await references.list(editor, { modelKey: "posts", search: "target", limit: 1 }),
    ).toEqual({ items: [] });
    const missing = { id: target.id, state: "missing" };
    expect(await references.resolve(editor, [target.id])).toEqual({
      [target.id]: { ...missing, inTrash: true },
    });
    expect(await references.resolve(viewer, [target.id])).toEqual({ [target.id]: missing });
    expect(await repository.resolveLinkTargets([target.id])).toEqual({ [target.id]: missing });

    const saved = await save(source, { related: [another.id, target.id] });
    await expect(save(saved, { related: [target.id, target.id] })).rejects.toMatchObject({
      issues: [{ code: "reference_target_missing", path: ["fields", "related", 1] }],
    });
    await expect(save(saved, { related: [target.id], other: target.id })).rejects.toMatchObject({
      issues: [{ code: "reference_target_missing", path: ["fields", "other"] }],
    });
    await publish(another);
    for (const action of [() => publish(saved), () => previewDraft(saved, "retained")]) {
      await expect(action()).rejects.toMatchObject({
        issues: [{ code: "reference_target_missing", path: ["fields", "related", 1] }],
      });
    }
    const restored = await restore(target);
    expect(restored).toMatchObject({ status: "restored", warnings: [] });
    if (restored.status !== "restored") return;
    expect(await references.resolve(editor, [target.id])).toMatchObject({
      [target.id]: { id: target.id, state: "unpublished" },
    });
    expect(await repository.load({ entryId: source.id })).toEqual(saved);
    for (const action of [() => publish(saved), () => previewDraft(saved, "unpublished")]) {
      await expect(action()).rejects.toMatchObject({
        issues: [{ code: "reference_target_unpublished", path: ["fields", "related", 1] }],
      });
    }
    await publish(restored.entry);
    expect(await previewDraft(saved, "published")).toMatchObject({ kind: "admitted" });
    expect(await publish(saved)).toMatchObject({
      entry: { published: { fields: saved.draft.fields } },
    });
  },
);

contract(
  "suppresses Trash sources from impact while following their saved edges in the draft cycle proof",
  async (runtime, expect) => {
    const { block, repository, create, save, rows, move, restore, references, query } =
      await setup(runtime);
    const target = await create("target");
    const source = await create("source", { url: `entry:${target.id}` }, [
      {
        key: blockKey("hidden"),
        type: block.type,
        schemaVersion: 1,
        position: 1000,
        hidden: true,
        settings: {},
        data: { values: [{ entry: target.id }] },
      },
    ]);
    const connector = await create("connector", { other: source.id });
    const urlImpact = () => repository.readLinkImpact({ ...query(target), actorId: editor.id });
    const typedImpact = () => references.impact(editor, query(target));
    const initial = await rows(source);
    const before = await urlImpact();
    expect(before).toMatchObject({ sources: [{ entryId: source.id, phase: "draft" }] });
    expect(await typedImpact()).toMatchObject({
      hasDraftUsages: true,
      sources: [{ entryId: source.id }],
    });
    await move(source);
    expect(await rows(source)).toEqual(initial);
    const whileRetained = await urlImpact();
    expect(whileRetained).toMatchObject({ sources: [] });
    expect(whileRetained.receipt).not.toBe(before.receipt);
    expect(await typedImpact()).toMatchObject({ hasDraftUsages: false, sources: [] });
    await expect(save(target, { other: connector.id })).rejects.toMatchObject({
      issues: [
        {
          code: "reference_cycle",
          path: ["fields", "other"],
          details: { witness: [target.id, connector.id, source.id, target.id] },
        },
      ],
    });

    const active = await restore(source);
    expect(active).toMatchObject({ status: "restored", warnings: [] });
    if (active.status !== "restored") return;
    expect(await urlImpact()).toMatchObject({ sources: [{ entryId: source.id }] });
    expect(await typedImpact()).toMatchObject({ hasDraftUsages: true });
    await move(active.entry);
    await move(target);
    expect(await restore(active.entry)).toMatchObject({
      status: "restored",
      warnings: [
        {
          path: "/blocks/0/data/values/0/entry",
          targetId: target.id,
          reason: "unavailable-reference",
        },
      ],
    });
    const selection = {
      purpose: "reference",
      sourceKey: "hidden",
      area: "data",
      pointer: "/values/0/entry",
      targetId: target.id,
      models: ["posts"],
      delivered: false,
    } as const;
    const sync = (allowMissing: boolean) =>
      repository.inspectConfigurationSyncReferences!({
        renames: [],
        checks: [
          {
            modelKey: source.model.key,
            entryId: source.id,
            snapshotId: source.draft.id,
            state: "draft",
            title: source.draft.title,
            references: [selection],
            selections: [{ reference: selection, allowMissing }],
          } satisfies ConfigurationSyncReferenceCheck,
        ],
      });
    expect(await sync(true)).toEqual([]);
    expect(await sync(false)).toMatchObject([
      { code: "reference_target_missing", targetId: target.id },
    ]);
    const purged = await repository.purgeTrashEntry({
      entryId: target.id,
      expectedRevision: target.draft.revision + 1,
      confirmation: target.draft.title,
      purgedBy: admin,
      purgedAt: unixMilliseconds(200),
    });
    expect(purged).toEqual({ status: "purged" });
    expect(await rows(source)).toEqual(initial);
    expect(await references.resolve(editor, [target.id])).toEqual({
      [target.id]: { id: target.id, state: "missing" },
    });
  },
);
