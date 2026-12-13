import { ContentUseCases, MediaUseCases } from "@lacecms/application";
import { defineCollection, defineConfig } from "@lacecms/config";
import { defineBlock, field } from "@lacecms/content";
import { blockKey, mediaId, unixMilliseconds } from "@lacecms/domain";
import { InMemoryObjectStorage } from "../../adapters/fakes.js";
import { viewer } from "../../fixtures/actors.js";
import { bytesStream } from "../../shared/assertions.js";
import {
  admin,
  applySync,
  editor,
  registerContract,
  resolveRoute,
  save,
  seedMedia,
  seedSessionActor,
  sequence,
} from "../shared.js";
import type { RepositoryContractCase } from "../shared.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);

contract(
  "protects retained Trash media across admission, resumed edits and deletion",
  async (runtime, expect) => {
    const asset = defineBlock({ type: "asset", version: 1, fields: { image: field.media() } });
    const config = await defineConfig({
      blocks: [asset],
      content: [
        defineCollection({
          key: "posts",
          version: 1,
          route: "/blog/:slug",
          fields: { cover: field.media() },
          blocks: [asset.type],
          seo: {},
        }),
      ],
    });
    const { repository, sql } = await runtime.open({ resolveModel: resolveRoute });
    await applySync(repository, config.runtime.content, 1);
    await seedMedia(sql, "shared");
    await seedSessionActor(sql, editor);
    await seedSessionActor(sql, admin);
    const id = mediaId("shared");
    const clock = { now: () => unixMilliseconds(100) };
    const content = new ContentUseCases({
      listQueryLimits: runtime.listQueryLimits,
      clock,
      config: config.runtime,
      content: repository,
      media: repository,
      idGenerator: { next: sequence("trash-owner") },
    });
    const storage = new InMemoryObjectStorage();
    const storageKey = `media/${id}`;
    await storage.put({
      key: storageKey,
      contentType: "image/png",
      body: bytesStream(Uint8Array.of(1, 2, 3)),
    });
    const dependencies = {
      clock,
      idGenerator: { next: sequence("media") },
      imageInspector: {
        async inspect() {
          return { height: 1, width: 1 };
        },
      },
      logger: { error() {} },
      media: repository,
      storage,
    };
    const media = new MediaUseCases({ ...dependencies, drafts: content });
    const input = { actor: editor, mediaId: id };
    const create = (slug: string) => ({ actor: editor, title: slug, modelKey: "posts", slug });
    const first = await content.create({ ...create("first"), fields: { cover: id }, blocks: [] });
    const pending = await content.create({
      ...create("pending"),
      fields: { cover: id },
      blocks: [],
    });
    const retained = await content.create({
      ...create("private"),
      fields: {},
      seo: { image: id },
      blocks: [
        {
          key: blockKey("hidden"),
          type: asset.type,
          schemaVersion: 1,
          position: 1000,
          hidden: true,
          data: { image: id },
        },
      ],
    });
    const step = (entryId: typeof first.id) => ({
      ...input,
      step: "entry" as const,
      entryId,
      expectedRevision: 1,
    });
    expect(await media.detachDeletion(input)).toMatchObject({
      state: "drafts",
      drafts: [first, pending, retained].map(({ id: entryId }) => ({
        entryId,
        expectedRevision: 1,
      })),
    });
    expect(await media.detachDeletion(step(first.id))).toEqual({
      state: "entry-complete",
      entryId: first.id,
    });

    const raced = new MediaUseCases({
      ...dependencies,
      drafts: {
        async detachMedia(command) {
          await content.delete({ actor: editor, entryId: retained.id, expectedRevision: 1 });
          return content.detachMedia(command);
        },
      },
    });
    await expect(raced.detachDeletion(step(pending.id))).rejects.toMatchObject({
      code: "MEDIA_IN_USE",
    });
    expect(await repository.load({ entryId: first.id })).toMatchObject({
      draft: { fields: {}, revision: 2 },
    });
    expect(await repository.load({ entryId: pending.id })).toEqual(pending);

    const usage = [
      {
        entryId: retained.id,
        title: "private",
        inTrash: true,
        status: "draft",
        locations: [
          { source: "seo", field: "image", states: ["draft"] },
          {
            source: "block",
            blockType: asset.type,
            blockKey: "hidden",
            field: "image",
            states: ["draft"],
          },
        ],
      },
      {
        entryId: pending.id,
        title: "pending",
        status: "draft",
        locations: [{ source: "field", field: "cover", states: ["draft"] }],
      },
    ];
    expect(await media.get(input)).toMatchObject({ usageCount: 2, usage });
    expect(await media.get({ ...input, actor: viewer })).toMatchObject({
      usageCount: 2,
      usage: [usage[1]],
    });
    expect(await repository.loadMediaUsage({ mediaId: id, limit: 1 })).toMatchObject([usage[1]]);
    expect(
      await repository.loadMediaUsage({ mediaId: id, limit: 1, includeTrash: true }),
    ).toMatchObject([usage[0]]);

    for (const action of [
      () => media.requestDeletion(input),
      () => media.detachDeletion(input),
      () => media.detachDeletion(step(pending.id)),
      () => media.detachDeletion(step(retained.id)),
      () => media.detachDeletion({ ...input, step: "finish" }),
      () =>
        repository.saveDetachedDraft({
          ...save(retained.id, 2, 110),
          draftId: retained.draft.id,
          mediaId: id,
        }),
    ])
      await expect(action()).rejects.toMatchObject({ code: "MEDIA_IN_USE" });
    const events = () =>
      sql.all("select id from outbox_events where type='media.delete.requested'");
    expect(await events()).toEqual([]);
    expect(await repository.load({ entryId: pending.id })).toEqual(pending);
    expect(await repository.listTrash({ limit: 1 })).toMatchObject({
      items: [{ entryId: retained.id, revision: 2 }],
    });
    await content.save({
      ...create("pending"),
      entryId: pending.id,
      expectedRevision: 1,
      fields: {},
      blocks: [],
    });
    expect(await media.get({ ...input, actor: viewer })).toMatchObject({
      usageCount: 1,
      usage: [],
    });

    expect(
      await repository.purgeTrashEntry({
        entryId: retained.id,
        expectedRevision: 2,
        confirmation: retained.draft.title,
        purgedBy: admin,
        purgedAt: unixMilliseconds(200),
      }),
    ).toEqual({ status: "purged" });
    expect(await media.get(input)).toMatchObject({ usageCount: 0, usage: [], status: "active" });
    expect(await storage.get(storageKey)).not.toBeNull();
    expect(await events()).toEqual([]);
    expect(await media.detachDeletion(step(retained.id))).toEqual({
      state: "entry-complete",
      entryId: retained.id,
    });
    expect(await media.detachDeletion({ ...input, step: "finish" })).toMatchObject({
      status: "deleting",
      usageCount: 0,
    });
    expect(await events()).toHaveLength(1);
  },
);
