import { ContentUseCases } from "@lacecms/application";
import { defineCollection, defineConfig } from "@lacecms/config";
import { CLOUDFLARE_LIST_QUERY_LIMITS } from "@lacecms/content";
import { actorId, contentModelKey, unixMilliseconds, type ContentEntry } from "@lacecms/domain";
import { afterEach, expect, test, vi } from "vitest";
import { createCloudflareWorker, TRASH_MAINTENANCE_CRON } from "./index.js";
import { countingD1 } from "./test-support/d1-test-harness.js";
import { measureInvocation } from "./test-support/invocation-budget.js";
import { enabledSchedules } from "./test-support/schedule-queue.js";
import { createWorkerFixture } from "./test-support/worker-harness.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const notes = contentModelKey("notes");
const admin = { id: actorId("trash-admin"), role: "admin" } as const;
const day = 86_400_000;
const delivery = (body: unknown) => ({ body, attempts: 1, ack: vi.fn(), retry: vi.fn() });

async function setup(send?: (body: unknown) => Promise<void>) {
  const config = (retentionDays: number | null) =>
    defineConfig({
      content: [defineCollection({ key: notes, version: 1 })],
      trash: { retentionDays },
    });
  let time = unixMilliseconds(1_000_000_000);
  const clock = { now: () => time };
  const info = vi.fn<(record: Record<string, string>) => void>();
  const error = vi.fn<(record: Record<string, string>) => void>();
  const logged = { info, error };
  const initialConfig = await config(1);
  const fixture = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: initialConfig,
    clock,
    operationalLogger: logged,
    ...(send && { env: { PUBLICATION_QUEUE: { send } } }),
  });
  const db = fixture.local.database;
  await db
    .prepare(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, '', ?, 1, 'admin', 0, 1, 1)",
    )
    .bind(admin.id, "trash-admin@lace.test")
    .run();

  let nextId = 0;
  const content = (runtime = fixture.runtime, normalized = initialConfig) =>
    new ContentUseCases({
      clock,
      config: normalized.runtime,
      content: runtime.repository,
      media: runtime.repository,
      idGenerator: { next: () => `entry-${++nextId}` },
      listQueryLimits: CLOUDFLARE_LIST_QUERY_LIMITS,
    });
  const service = content();
  const create = (title: string) =>
    service.create({ actor: admin, modelKey: notes, title, fields: {}, blocks: [] });
  const move = ({ id, draft }: ContentEntry, writer = service) =>
    writer.delete({ actor: admin, entryId: id, expectedRevision: draft.revision });
  return {
    ...fixture,
    db,
    create,
    move,
    service,
    content,
    config,
    clock,
    logged,
    setTime: (now: number) => {
      time = unixMilliseconds(now);
    },
  };
}

async function reviewMove({ runtime }: Awaited<ReturnType<typeof setup>>, entry: ContentEntry) {
  const result = await runtime.trashGroups.review(admin, {
    action: "move",
    modelKey: notes,
    selection: [{ entryId: entry.id, expectedRevision: entry.draft.revision }],
  });
  if (result.status !== "reviewed") throw new Error("Missing move review.");
  return {
    reviewId: result.review.reviewId,
    requestKey: "private-replay-key",
    confirmed: true,
  } as const;
}

test("Worker delivers a discriminated Trash group and cron recovers a lost notification", async () => {
  const send = vi.fn(async (_body: unknown, _options?: { delaySeconds: number }) => {});
  const f = await setup(send);
  const entry = await f.create("Private queue title");
  await f.service.publish({
    actor: admin,
    entryId: entry.id,
    expectedRevision: entry.draft.revision,
  });
  const input = await reviewMove(f, entry);
  send.mockRejectedValueOnce(new Error("storage detail for Private queue title"));
  const admitted = await f.runtime.trashGroups.confirm(admin, input);
  if (admitted.status !== "accepted") throw new Error("Group was not admitted.");
  const { groupId } = admitted;
  const body = { version: 1, type: "trash-group", groupId };
  expect(send.mock.calls).toEqual([[body]]);
  expect(await f.runtime.trashGroups.confirm(admin, input)).toEqual({
    status: "replayed",
    groupId,
  });
  expect(send).toHaveBeenCalledTimes(1);

  const before = await f.runtime.repository.publishedContentVersion();
  await f.worker.scheduled({ cron: "* * * * *" }, f.env, f.ctx);
  expect(await f.runtime.repository.publishedContentVersion()).toBe(before);
  const measured = countingD1(f.db);
  const env = { ...f.env, ...enabledSchedules, DB: measured.binding };
  const cron = () => f.worker.scheduled({ cron: TRASH_MAINTENANCE_CRON }, env, f.ctx);
  await measureInvocation("Trash recovery after lost queue notification", measured.stats, cron);
  expect(await f.runtime.repository.publishedContentVersion()).toBe(before + 1);
  expect(send).toHaveBeenCalledTimes(1);

  const bad = delivery({ ...body, confirmation: "Private queue title" });
  await f.worker.queue({ messages: [bad] }, env, f.ctx);
  expect(bad.ack).toHaveBeenCalledOnce();
  const first = delivery(body);
  const extra = delivery(body);
  const duplicate = delivery(body);
  await measureInvocation("Trash queue closure with a covering build", measured.stats, () =>
    f.worker.queue({ messages: [first, extra] }, env, f.ctx),
  );
  await f.worker.queue({ messages: [duplicate] }, env, f.ctx);
  expect(first.ack).toHaveBeenCalledOnce();
  expect(extra.retry).toHaveBeenCalledWith({ delaySeconds: 1 });
  expect(duplicate.ack).toHaveBeenCalledOnce();
  expect(await f.runtime.trashGroups.page(admin, groupId, { limit: 1 })).toMatchObject({
    counts: { moved: 1 },
    closedAt: f.clock.now(),
    build: { targetVersion: before + 1 },
  });

  const second = await f.create("Second private queue title");
  const fresh = await reviewMove(f, second);
  const another = await f.runtime.trashGroups.confirm(admin, { ...fresh, requestKey: "continue" });
  if (another.status !== "accepted") throw new Error("Missing second group.");
  const secondBody = { ...body, groupId: another.groupId };
  const memberDelivery = delivery(secondBody);
  await f.worker.queue({ messages: [memberDelivery] }, env, f.ctx);
  expect(send.mock.lastCall).toEqual([secondBody, { delaySeconds: 0 }]);
  expect(memberDelivery.ack).toHaveBeenCalledOnce();
  const continuation = delivery(secondBody);
  await f.worker.queue({ messages: [continuation] }, env, f.ctx);
  expect(continuation.ack).toHaveBeenCalledOnce();
  expect(await f.runtime.trashGroups.page(admin, another.groupId, { limit: 1 })).toMatchObject({
    counts: { moved: 1 },
    closedAt: f.clock.now(),
    build: null,
  });
  expect(f.logged.error).toHaveBeenCalledWith({
    component: "trash-group",
    groupId,
    outcome: "notification_failed",
  });
  expect(JSON.stringify([...f.logged.error.mock.calls, ...f.logged.info.mock.calls])).not.toMatch(
    /Private|storage detail|private-replay-key/u,
  );
});

test("Worker expires replay at seven days and prunes large results in bounded passes", async () => {
  const f = await setup();
  const first = await f.create("first replay");
  const request = await reviewMove(f, first);
  const admitted = await f.runtime.trashGroups.confirm(admin, request);
  if (admitted.status !== "accepted") throw new Error("Missing replayable group.");
  const { groupId } = admitted;
  const cron = () => f.worker.scheduled({ cron: TRASH_MAINTENANCE_CRON }, f.env, f.ctx);
  await cron();
  await cron();
  const closedAt = f.clock.now();
  const sevenDays = closedAt + 7 * day;
  f.setTime(sevenDays - 1);
  expect(await f.runtime.trashGroups.confirm(admin, request)).toEqual({
    status: "replayed",
    groupId,
  });
  expect(await f.runtime.trashGroups.recover(admin, request.requestKey)).toEqual({ groupId });
  f.setTime(sevenDays);
  expect(await f.runtime.trashGroups.page(admin, groupId, { limit: 1 })).toBeNull();
  expect(await f.runtime.trashGroups.recover(admin, request.requestKey)).toBeNull();
  expect(await f.runtime.trashGroups.confirm(admin, request)).toEqual({ status: "expired" });
  await cron();
  expect(
    await f.db.prepare("select id from entry_trash_groups where id=?").bind(groupId).first(),
  ).toBeNull();

  await f.db.batch([
    f.db
      .prepare(`insert into entry_trash_groups
        (id,actor_id,action,request_key,fingerprint,total,sequence_ceiling,sequence_cursor,created_at,due_at,closed_at)
        values ('large',?,'empty','large-key','digest',103,103,103,?,?,?)`)
      .bind(admin.id, closedAt, closedAt, closedAt),
    f.db.prepare(`with recursive seq(i) as (values(1) union all select i+1 from seq where i<103)
        insert into entry_trash_group_items (group_id,entry_id,ordinal,model_key,title,revision,move_sequence,state)
        select 'large','expired-'||i,i,'notes','private expired result',1,i,'purged' from seq`),
    f.db
      .prepare(`insert into entry_trash_reviews
        (id,actor_id,action,model_key,total,graph_revision,created_at,expires_at)
        values ('expired-review',?,'move','notes',1,1,?,?)`)
      .bind(admin.id, closedAt - 1, closedAt),
    f.db
      .prepare(`insert into entry_trash_review_items (review_id,entry_id,ordinal,model_key,title,revision)
        values ('expired-review','target',0,'notes','private expired review',1)`),
    f.db.prepare(`with recursive seq(i) as (values(1) union all select i+1 from seq where i<103)
        insert into entry_trash_review_sources
          (review_id,target_entry_id,source_entry_id,snapshot_id,kind,phase,locations_hash,usage_count,delivered_count)
        select 'expired-review','target','ref-'||i,'snapshot','url-link','draft','hash',1,0 from seq`),
  ]);
  const second = await f.create("after expiry");
  const newReview = await reviewMove(f, second);
  const reused = await f.runtime.trashGroups.confirm(admin, {
    ...newReview,
    requestKey: "large-key",
  });
  if (reused.status !== "accepted") throw new Error("Expired request key was not reusable.");
  const oldItems = () =>
    f.db
      .prepare("select count(*) as count from entry_trash_group_items where group_id='large'")
      .first();
  const oldGroup = () => f.db.prepare("select id from entry_trash_groups where id='large'").first();
  const witnesses = () =>
    f.db
      .prepare(
        "select count(*) as count from entry_trash_review_sources where review_id='expired-review'",
      )
      .first();
  expect(await oldItems()).toEqual({ count: 103 });

  await cron();
  expect(await oldGroup()).toEqual({ id: "large" });
  expect(await oldItems()).toEqual({ count: 3 });
  expect(await witnesses()).toEqual({ count: 3 });
  await cron();
  expect(await oldGroup()).toBeNull();
  expect(await oldItems()).toEqual({ count: 0 });
  expect(await witnesses()).toEqual({ count: 0 });
  expect(
    await f.db.prepare("select id from entry_trash_reviews where id='expired-review'").first(),
  ).toBeNull();
  expect(await f.runtime.trashGroups.recover(admin, "large-key")).toEqual({
    groupId: reused.groupId,
  });
});

test.each([false, true])(
  "Worker advances groups and sweeps dated rows only after resume (queue=%s)",
  async (queue) => {
    const f = await setup(queue ? async () => {} : undefined);
    const dated = await f.create("dated");
    const secondDated = await f.create("also-dated");
    await f.move(dated);
    await f.move(secondDated);
    const deadline = f.clock.now() + day;
    const undated = await f.create("undated");
    const pausedConfig = await f.config(null);
    const paused = createCloudflareWorker({
      config: pausedConfig,
      clock: f.clock,
      operationalLogger: f.logged,
    });
    const measured = countingD1(f.db);
    const env = { ...f.env, ...enabledSchedules, DB: measured.binding };
    const pausedRuntime = paused.runtime(env);
    const pausedFixture = { ...f, runtime: pausedRuntime };
    const input = await reviewMove(pausedFixture, undated);
    const admitted = await pausedRuntime.trashGroups.confirm(admin, input);
    if (admitted.status !== "accepted") throw new Error("Group was not admitted without a queue.");
    f.setTime(deadline);
    const scheduled = { cron: TRASH_MAINTENANCE_CRON };
    await paused.scheduled(scheduled, env, f.ctx);
    await paused.scheduled(scheduled, env, f.ctx);
    expect(
      await pausedRuntime.trashGroups.page(admin, admitted.groupId, { limit: 1 }),
    ).toMatchObject({
      counts: { moved: 1 },
      closedAt: deadline,
      build: null,
    });
    expect((await pausedRuntime.repository.listTrash({ limit: 5 })).total).toBe(3);

    const active = f.worker.runtime(env);
    const published = await f.create("Public before cron");
    await f.service.publish({
      actor: admin,
      entryId: published.id,
      expectedRevision: published.draft.revision,
    });
    const move = await reviewMove({ ...f, runtime: active }, published);
    // The earlier group still owns its replay key for seven days.
    const publicMove = await active.trashGroups.confirm(admin, {
      ...move,
      requestKey: "public-during-sweep",
    });
    if (publicMove.status !== "accepted") throw new Error("Missing published move.");
    await measureInvocation(
      "Trash cron moves a publication and sweeps a due row",
      measured.stats,
      () => f.worker.scheduled(scheduled, env, f.ctx),
    );
    expect((await active.repository.listTrash({ limit: 5 })).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entryId: undated.id, purgeAt: null }),
        expect.objectContaining({ entryId: published.id, purgeAt: deadline + day }),
      ]),
    );
    expect((await active.repository.listTrash({ limit: 5 })).total).toBe(3);
    await f.worker.scheduled(scheduled, env, f.ctx);
    expect((await active.repository.listTrash({ limit: 5 })).total).toBe(2);
    expect(await active.trashGroups.page(admin, publicMove.groupId, { limit: 1 })).toMatchObject({
      build: { eventId: expect.any(String) },
    });
    expect(f.logged.info).toHaveBeenCalledWith({
      component: "trash-maintenance",
      outcome: "sweep",
      oldestDueAt: String(deadline),
      purged: "1",
      skipped: "0",
      failed: "0",
    });
  },
);

test("Trash cron leaves D1 budget for a transient member failure and a due purge", async () => {
  const f = await setup(async () => {});
  const dated = await f.create("due during a retry");
  await f.move(dated);
  const publication = await f.create("published before a retry");
  await f.service.publish({
    actor: admin,
    entryId: publication.id,
    expectedRevision: publication.draft.revision,
  });
  const confirmed = await f.runtime.trashGroups.confirm(admin, await reviewMove(f, publication));
  if (confirmed.status !== "accepted") throw new Error("Missing retryable group.");
  await f.db
    .prepare(`create trigger overload_public_move before update on content_entries
    when old.published_snapshot_id is not null and new.deleted_at is not null
    begin select raise(abort,'overloaded'); end`)
    .run();
  const measured = countingD1(f.db);
  const env = { ...f.env, ...enabledSchedules, DB: measured.binding };
  const cron = () => f.worker.scheduled({ cron: TRASH_MAINTENANCE_CRON }, env, f.ctx);
  f.setTime(f.clock.now() + day);
  await measureInvocation(
    "Trash cron records a storage retry and purges a due row",
    measured.stats,
    cron,
  );
  expect(
    await f.db
      .prepare("select attempts,state from entry_trash_group_items where group_id=?")
      .bind(confirmed.groupId)
      .first(),
  ).toEqual({ attempts: 1, state: "pending" });
  expect((await f.runtime.repository.listTrash({ limit: 1 })).total).toBe(0);

  await f.db.prepare("drop trigger overload_public_move").run();
  f.setTime(f.clock.now() + 1_000);
  await cron();
  await cron();
  expect(await f.runtime.trashGroups.page(admin, confirmed.groupId, { limit: 1 })).toMatchObject({
    counts: { moved: 1, pending: 0 },
    build: { eventId: expect.any(String) },
  });
});
