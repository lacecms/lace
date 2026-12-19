import { admit, selection } from "./trash-group-fixture.js";
import {
  ContentUseCases,
  PublicationScheduleUseCases,
  EntryTrashGroupUseCases,
  EntryTrashUseCases,
  processSelectedTrashMember,
} from "@lacecms/application";
import { defineConfig, defineCollection, definePage, defineGlobal } from "@lacecms/config";
import { field } from "@lacecms/content";
import { actorId, contentModelKey, contentEntryId, unixMilliseconds } from "@lacecms/domain";
import {
  admin,
  editor,
  entry,
  resolveRoute,
  seedModels,
  seedSessionActor,
  sequence,
  publish,
  type RepositoryContractRuntime,
} from "../shared.js";
export const second = { ...admin, id: actorId("second") };

export async function setup(runtime: RepositoryContractRuntime) {
  const config = await defineConfig({
    content: [
      definePage({ key: "home", version: 1, path: "/" }),
      defineGlobal({ key: "settings", version: 1 }),
      defineCollection({
        key: "posts",
        version: 1,
        route: "/blog/:slug",
        visibility: { privateText: { field: "show", values: [true] } },
        fields: {
          show: field.boolean(),
          privateText: field.text(),
          body: field.text({ required: true }),
          link: field.url(),
          related: field.reference({ models: ["testimonials"] }),
        },
      }),
      defineCollection({ key: "testimonials", version: 1, fields: {} }),
    ],
  });
  const h = await runtime.open({
    resolveModel: resolveRoute,
    resolveTrashModel: (key) => config.runtime.content.find((m) => m.key === key),
  });
  const { sql, repository: r } = h;
  const kinds = ["home", "settings", "posts", "testimonials"] as const;
  await seedModels(sql, ...kinds);
  for (const actor of [admin, second, editor]) await seedSessionActor(sql, actor);
  for (const model of config.runtime.content)
    await sql.run(
      "update content_models set structure_hash=?,projection_hash=? where key=?",
      model.structureHash,
      model.projectionHash,
      model.key,
    );
  for (const key of kinds)
    await r.create({
      entry: entry(key, key, {
        updatedAt: 1,
        ...(key === "posts"
          ? { slug: "post", fields: { body: "text", show: false, privateText: "hidden" } }
          : {}),
      }),
      mediaReferences: [],
    });
  let now = 10;
  const clock = { now: () => unixMilliseconds(now) };
  const ids = { next: sequence("appointments") };
  const content = new ContentUseCases({
    config: config.runtime,
    content: r,
    media: r,
    clock,
    idGenerator: ids,
    listQueryLimits: runtime.listQueryLimits,
  });
  const manager = (port = r.publicationSchedules) =>
    new PublicationScheduleUseCases(port, content, clock, ids, () => true);
  const request = (entryId = "posts", expectedVersion: string | null = null, revision = 1) => ({
    operation: "schedule" as const,
    entryId,
    expectedVersion,
    revision,
    requestedAt: 100,
    requestKey: ids.next(),
    acknowledgeLatest: true,
  });
  async function schedule(id = "posts", revision = 1) {
    const result = await manager().manage(admin, request(id, null, revision));
    if (result.kind !== "accepted" || result.schedule.state !== "pending")
      throw Error(JSON.stringify(result));
    return result.schedule;
  }
  return {
    ...h,
    clock,
    kinds,
    content,
    manager,
    schedule,
    request,
    s: r.publicationSchedules,
    r,
    at: (value: number) => {
      now = value;
    },
  };
}

export async function trashCase(
  runtime: RepositoryContractRuntime,
  published: boolean,
  grouped: boolean,
) {
  const h = await setup(runtime);
  const { r, clock, schedule, at } = h;
  const entryId = contentEntryId("posts");
  if (published) await r.publish(publish(entryId, 1, 5));
  await schedule();
  at(30);
  const actor = published ? admin : editor;
  const retention = { retentionDays: 7 };
  const groups = new EntryTrashGroupUseCases(clock, r.trashGroups);
  const target = (await r.load({ entryId }))!;
  const groupId = grouped
    ? await admit(groups, actor, "move", {
        action: "move",
        modelKey: contentModelKey("posts"),
        selection: selection(target),
      })
    : null;
  const lease = groupId ? await r.trashGroups.worker.claimTrashGroup(groupId, clock.now()) : null;
  if (grouped && !lease) throw Error("Expected group claim");
  async function move(repository = r) {
    if (lease)
      return (
        await processSelectedTrashMember(repository.trashGroups.worker, lease, retention, clock)
      ).status;
    const trash = new EntryTrashUseCases({
      activeEntries: repository,
      trash: repository,
      clock,
      retention,
    });
    return (await trash.move(actor, { entryId, expectedRevision: 1 })).status;
  }
  return { ...h, move };
}
