import { defineCollection, defineConfig } from "@lacecms/config";
import { actorId, type Actor } from "@lacecms/domain";
import { expect, onTestFinished, test, vi } from "vitest";
import * as platform from "../index.js";
import { openNodeTestRuntime } from "../test-support/node-runtime-harness.js";

test("overlapping confirmed groups on disk settle once under their submitting accounts' current authority", async () => {
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  onTestFinished(() => info.mockRestore());
  const closureLog = (groupId: string) =>
    info.mock.calls
      .map(([line]) => JSON.parse(line))
      .filter((entry) => entry.component === "publication-group" && entry.groupId === groupId);
  const config = await defineConfig({ content: [defineCollection({ key: "notes", version: 1 })] });
  const firstAdmin = { id: actorId("first-admin"), role: "admin" } as const;
  const secondAdmin = { id: actorId("second-admin"), role: "admin" } as const;
  let actor: Actor = firstAdmin;
  const h = await openNodeTestRuntime(platform, {
    config,
    sync: true,
    actors: { resolve: async () => actor },
  });
  const insert = h.runtime.database.connection.prepare(
    "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, '', ?, 1, 'admin', 0, 1, 1)",
  );
  for (const admin of [firstAdmin, secondAdmin]) insert.run(admin.id, admin.id + "@lace.test");
  async function row(title: string) {
    const entry = await h.runtime.content.create({
      actor,
      modelKey: "notes",
      title,
      fields: {},
      blocks: [],
    });
    return { entryId: entry.id, revision: entry.draft.revision };
  }
  const shared = await row("Shared");
  const revoked = await row("Revoked");
  const independent = await row("Independent");
  const path = "/api/v1/admin/collections/notes/publication-groups";
  async function submit(selection: (typeof shared)[], key = "review") {
    const res = await h.request(path, {
      method: "POST",
      headers: { "idempotency-key": key },
      body: JSON.stringify({ selection }),
    });
    expect(res.status).toBe(202);
    return ((await res.json()) as { groupId: string }).groupId;
  }

  const baseVersion = await h.runtime.repository.publishedContentVersion();
  const existingBuild = h.runtime.database.connection
    .prepare("select id from outbox_events where type='site.build.requested'")
    .get() as { id: string };
  expect(existingBuild).toBeDefined();
  const a = await submit([shared, revoked]);
  await h.runtime.advancePublicationGroups();
  const originalSnapshot = (await h.runtime.repository.load({ entryId: shared.entryId }))?.published
    ?.id;
  expect(originalSnapshot).toBeTruthy();
  actor = secondAdmin;
  const b = await submit([shared, independent]);
  expect(b).not.toBe(a);
  h.runtime.database.connection.prepare("delete from user where id=?").run(firstAdmin.id);
  h.reopen(config);
  const { repository, database } = h.runtime;
  database.connection.exec(`create temp table observed_closures (group_id text);
    create temp trigger record_closure after update of closed_at on publication_groups
    when new.closed_at is not null begin insert into observed_closures values(new.id); end;`);
  const groups = repository.publicationGroups;
  for (let i = 0; i < 5; i++) await h.runtime.advancePublicationGroups();
  expect(await groups.due(Date.now(), 10)).toEqual([]);
  expect(await repository.publishedContentVersion()).toBe(baseVersion + 2);
  expect((await repository.load({ entryId: shared.entryId }))?.published?.id).toBe(
    originalSnapshot,
  );
  expect((await repository.load({ entryId: revoked.entryId }))?.published).toBeUndefined();
  const status = await groups.page(b, secondAdmin.id, "notes", -1, 10, Date.now());
  expect(status?.counts).toEqual({ published: 1, current: 1, failed: 0, pending: 0 });
  expect(status?.items.map((item) => item.state)).toEqual(["current", "published"]);
  expect(status?.closedAt).toBeTypeOf("number");
  expect(closureLog(b)).toEqual([
    {
      component: "publication-group",
      groupId: b,
      outcome: "closed",
      published: 1,
      current: 1,
      failed: 0,
      retries: 0,
      eventId: status?.receipt?.eventId,
      targetVersion: status?.receipt?.targetVersion,
    },
  ]);
  const finalPage = await h.request(path + "/" + b + "?limit=1");
  expect(finalPage.status).toBe(200);
  expect(await finalPage.json()).toMatchObject({
    groupId: b,
    closedAt: new Date(status!.closedAt!).toISOString(),
    counts: status?.counts,
    receipt: status?.receipt,
    nextCursor: "0",
  });
  expect(await submit([shared, independent])).toBe(b);
  expect(await groups.page(a, firstAdmin.id, "notes", -1, 10, Date.now())).toBeNull();
  expect(
    database.connection
      .prepare("select state,reason from publication_group_items where group_id=? order by ordinal")
      .all(a),
  ).toEqual([
    { state: "published", reason: null },
    { state: "failed", reason: "AUTHORIZATION_DENIED" },
  ]);
  // Configuration sync already queued a build. Both groups must extend its coverage.
  const closures = database.connection.prepare(
    "select closed_at, json_extract(receipt_json,'$.eventId') as event, json_extract(receipt_json,'$.coalesced') as coalesced from publication_groups order by closed_at,coalesced",
  );
  const before = closures.all();
  expect(before).toEqual([
    { closed_at: expect.any(Number), event: existingBuild.id, coalesced: 1 },
    { closed_at: expect.any(Number), event: existingBuild.id, coalesced: 1 },
  ]);
  expect(
    database.connection
      .prepare("select id from outbox_events where type='site.build.requested'")
      .all(),
  ).toEqual([{ id: status?.receipt?.eventId }]);
  await h.runtime.advancePublicationGroups();
  expect(closures.all()).toEqual(before);
  expect(
    database.connection.prepare("select group_id from observed_closures order by group_id").all(),
  ).toEqual([a, b].sort().map((group_id) => ({ group_id })));
  const current = await submit([shared], "review-current");
  await h.runtime.advancePublicationGroups();
  await h.runtime.advancePublicationGroups();
  const unchanged = await groups.page(current, secondAdmin.id, "notes", -1, 10, Date.now());
  expect(unchanged?.closedAt).toBeTypeOf("number");
  expect(unchanged?.receipt).toBeNull();
  expect(closureLog(current)).toEqual([
    {
      component: "publication-group",
      groupId: current,
      outcome: "closed",
      published: 0,
      current: 1,
      failed: 0,
      retries: 0,
      eventId: null,
      targetVersion: null,
    },
  ]);
});
