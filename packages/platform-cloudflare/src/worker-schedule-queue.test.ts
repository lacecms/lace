import { afterEach, expect, test, vi } from "vitest";
import { DeterministicClock } from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import { createCloudflareWorker } from "./index.js";
import { PREVIEW_MAINTENANCE_CRON, TRASH_MAINTENANCE_CRON } from "./runtime/worker.js";
import { createWorkerFixture } from "./test-support/worker-harness.js";
import { enabledSchedules, seedSchedules, message } from "./test-support/schedule-queue.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
async function setup(count = 1) {
  const clock = new DeterministicClock(unixMilliseconds(100));
  const send = vi.fn(async (_body: unknown) => {});
  const h = await createWorkerFixture(createCloudflareWorker, cleanups, {
    clock,
    env: { ...enabledSchedules, PUBLICATION_QUEUE: { send } },
  });
  const db = h.local.database;
  await db
    .prepare(
      "insert into user(id,name,email,email_verified,role,disabled,created_at,updated_at) values ('admin','Admin','admin@lace.test',1,'admin',0,1,1)",
    )
    .run();
  await db.prepare("delete from outbox_events").run();
  await seedSchedules(db, count);
  const cron = (cron = "* * * * *") => h.worker.scheduled({ cron }, h.env, h.ctx);
  return { ...h, db, clock, send, cron, schedules: h.runtime.repository.publicationSchedules };
}
test("minute recovery rotates lost notifications, isolates failures and skips dedicated passes", async () => {
  const f = await setup(4);
  const reserve = vi.spyOn(f.schedules, "reserveNotifications");
  for (const cron of [TRASH_MAINTENANCE_CRON, PREVIEW_MAINTENANCE_CRON]) await f.cron(cron);
  expect(reserve).not.toHaveBeenCalled();
  await f.schedules.reserveNotifications(100); // exit before sending
  f.clock.advanceBy(59999);
  await f.cron();
  expect(f.send).not.toHaveBeenCalled();
  f.send.mockRejectedValueOnce(Error("private send failure"));
  f.clock.advanceBy(1);
  await f.cron();
  expect(f.send).toHaveBeenCalledTimes(4);
  expect(f.logs).toContainEqual(expect.objectContaining({ outcome: "notification_failed" }));
  expect(JSON.stringify(f.logs)).not.toContain("private");
  // Drop even successfully enqueued messages.
  f.clock.advanceBy(60000);
  await f.cron();
  expect(f.send).toHaveBeenCalledTimes(8);
  for (let i = 1; i <= 4; i++) {
    const id = "entry-sp-" + i;
    expect(f.send).toHaveBeenCalledWith(message(id).body);
    expect(await f.schedules.load(id)).toMatchObject({
      attempts: 0,
      leaseUntil: null,
      state: "pending",
    });
  }
});

const id = "entry-sp-1";
test("strict routing retries extras and acknowledges paused, early, stale or invalid messages", async () => {
  const f = await setup(3);
  const claim = vi.spyOn(f.schedules, "claim");
  const first = message(id);
  const extras = [
    { version: 1, groupId: "group" },
    { version: 1, type: "trash-group", groupId: "trash" },
  ].map((body) => ({ ...message(id), body }));
  await f.worker.queue(
    { messages: [first, ...extras] },
    { ...f.env, LACE_SCHEDULE_PROCESSING_ENABLED: "false" },
    f.ctx,
  );
  expect(first.ack).toHaveBeenCalledOnce();
  for (const extra of extras) expect(extra.retry).toHaveBeenCalledWith({ delaySeconds: 1 });
  for (const change of [
    { actor: "private" },
    { groupId: "private" },
    { type: "unknown" },
    { version: 0 },
    { scheduleId: "" },
  ]) {
    const bad = {
      ...message(id),
      body: { version: 1, type: "publication-schedule", scheduleId: id, ...change },
    };
    await f.worker.queue({ messages: [bad] }, f.env, f.ctx);
    expect(bad.ack).toHaveBeenCalledOnce();
  }
  expect(claim).not.toHaveBeenCalled();
  expect(JSON.stringify(f.logs)).not.toContain("private");
  await f.db
    .prepare("update entry_publication_schedules set requested_at=101 where entry_id=?")
    .bind(id)
    .run();
  await f.db
    .prepare(
      "update entry_publication_schedules set schedule_id='new-id' where entry_id='entry-sp-2'",
    )
    .run();
  await f.db
    .prepare(
      "update entry_publication_schedules set state='cancelled',reason='published',completed_at=100,updated_at=100,notify_at=null,process_at=null where entry_id='entry-sp-3'",
    )
    .run();
  for (const key of [id, "entry-sp-2", "entry-sp-3"]) {
    const msg = message(key);
    await f.worker.queue({ messages: [msg] }, f.env, f.ctx);
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(await f.schedules.load(key)).toMatchObject({ attempts: 0 });
  }
});
test("racing deliveries publish once and duplicates never dispatch", async () => {
  const f = await setup();
  const pass = vi.spyOn(f.runtime.deletionDispatcher, "runOnce");
  const version = await f.runtime.repository.publishedContentVersion();
  const deliver = async () => {
    const msg = message(id);
    await f.worker.queue({ messages: [msg] }, f.env, f.ctx);
    expect(msg.ack).toHaveBeenCalledOnce();
  };
  await Promise.all([deliver(), deliver()]);
  await deliver();
  expect(await f.schedules.summary(id)).toMatchObject({
    attempts: 1,
    state: "published",
    targetVersion: version + 1,
  });
  expect(await f.runtime.repository.publishedContentVersion()).toBe(version + 1);
  expect(await f.db.prepare("select count(*) n from outbox_events").first()).toEqual({ n: 1 });
  expect(pass).toHaveBeenCalledOnce();
});
test("transport retries cannot bypass a lease or durable retry", async () => {
  const f = await setup();
  const consume = async () => {
    const msg = message(id, 100);
    await f.worker.queue({ messages: [msg] }, f.env, f.ctx);
    return msg;
  };
  const original = f.schedules.claim.bind(f.schedules);
  vi.spyOn(f.schedules, "claim").mockImplementationOnce(async (...args) => {
    await original(...args);
    throw Error("private claim failure");
  });
  expect((await consume()).retry).toHaveBeenCalledWith({ delaySeconds: 60 });
  expect(JSON.stringify(f.logs)).not.toContain("private");
  expect((await consume()).ack).toHaveBeenCalledOnce();
  f.clock.advanceBy(60000);
  vi.spyOn(f.schedules, "publish").mockRejectedValueOnce(Error("D1_ERROR: overloaded"));
  expect((await consume()).ack).toHaveBeenCalledOnce();
  expect(await f.schedules.load(id)).toMatchObject({ attempts: 2, processAt: 180100 });
  f.clock.advanceBy(119999);
  await consume();
  expect(await f.schedules.summary(id)).toMatchObject({ attempts: 2 });
  f.clock.advanceBy(1);
  await consume();
  expect(await f.schedules.summary(id)).toMatchObject({ attempts: 3, state: "published" });
});

async function managed() {
  const f = await setup(2);
  const permits: string[] = [];
  let paused = true;
  const env = {
    ...f.env,
    LACE_BACKUP_ENABLED: "true",
    LACE_BACKUP_RUNNER_SECRET: "a".repeat(43),
    CF_VERSION_METADATA: { id: "fixture" },
    BACKUP_COORDINATOR: {
      idFromName: () => "one",
      get: () => ({
        async fetch(request: Request) {
          const { kind } = (await request.json()) as { kind: string };
          permits.push(kind);
          return Response.json(kind !== "admit" || !paused);
        },
      }),
    },
  };
  const runtime = f.worker.runtime(env);
  const queue = (key = id) => f.worker.queue({ messages: [message(key)] }, env, f.ctx);
  const cron = () => f.worker.scheduled({}, env, f.ctx);
  return {
    ...f,
    permits,
    runtime,
    queue,
    cron,
    resume: () => {
      paused = false;
    },
  };
}
test("managed backup fences reservations, sends, publication and the whole outbox pass", async () => {
  const f = await managed();
  const before = await f.schedules.load(id);
  await f.cron();
  await expect(f.queue()).rejects.toThrow("Backup in progress");
  expect(f.send).not.toHaveBeenCalled();
  expect(await f.schedules.load(id)).toEqual(before);
  expect(f.permits).toEqual(["admit", "admit"]);
  f.resume();
  const sending = Promise.withResolvers<void>();
  f.send.mockImplementationOnce(() => sending.promise);
  const minute = f.cron();
  await vi.waitFor(() => expect(f.send).toHaveBeenCalled());
  expect(f.permits.at(-1)).toBe("admit");
  sending.resolve();
  await minute;
  expect(f.permits.at(-1)).toBe("release");
  const held = Promise.withResolvers<void>();
  const pass = vi
    .spyOn(f.runtime.buildDispatcher, "runOnce")
    .mockImplementationOnce(() => held.promise);
  const processing = f.queue();
  await vi.waitFor(() => expect(pass).toHaveBeenCalledOnce());
  expect(f.permits.at(-1)).toBe("admit");
  expect(await f.schedules.summary(id)).toMatchObject({ state: "published" });
  held.resolve();
  await processing;
  expect(f.permits.at(-1)).toBe("release");
  await f.queue("entry-sp-2"); // coalesced build
  await f.queue();
  expect(pass).toHaveBeenCalledTimes(2);
  expect(await f.db.prepare("select count(*) n from outbox_events").first()).toEqual({ n: 1 });
});
test("failed final write retains the backup permit and never wakes dispatch", async () => {
  const f = await managed();
  f.resume();
  const pass = vi.spyOn(f.runtime.deletionDispatcher, "runOnce");
  await f.db
    .prepare(
      "create trigger fail_schedule before update on entry_publication_schedules when new.state='published' begin select raise(abort,'D1_ERROR: overloaded'); end",
    )
    .run();
  await f.queue();
  expect(f.permits).toEqual(["admit"]);
  expect(pass).not.toHaveBeenCalled();
  expect(await f.schedules.summary(id)).toMatchObject({
    state: "pending",
    attempts: 1,
    processAt: 60100,
  });
  expect(await f.db.prepare("select count(*) n from outbox_events").first()).toEqual({ n: 0 });
  await f.queue();
  expect(pass).not.toHaveBeenCalled();
});
test("ordinary cron recovers an interrupted pass while duplicate, current and rejected work stay quiet", async () => {
  const f = await setup(2);
  const pass = vi
    .spyOn(f.runtime.buildDispatcher, "runOnce")
    .mockRejectedValueOnce(Error("private failure"));
  const consume = (key: string) => f.worker.queue({ messages: [message(key)] }, f.env, f.ctx);
  await consume(id);
  const receipt = await f.schedules.summary(id);
  expect(receipt?.state).toBe("published");
  await consume(id);
  expect(await f.schedules.summary(id)).toEqual(receipt);
  await f.db
    .prepare(
      "update entry_publication_schedules set schedule_id='current',state='pending',process_at=100,notify_at=100,revision=null,target_version=null,completed_at=null,attempts=0 where entry_id=?",
    )
    .bind(id)
    .run();
  await consume("current");
  expect(await f.schedules.summary("current")).toMatchObject({ state: "current" });
  await f.db.prepare("update user set disabled=1").run();
  await consume("entry-sp-2");
  expect(await f.schedules.summary("entry-sp-2")).toMatchObject({ reason: "authority_lost" });
  expect(pass).toHaveBeenCalledOnce();
  f.clock.advanceBy(6000);
  await f.cron();
  expect(f.triggers).toHaveLength(1);
  expect(f.triggers[0]).toMatchObject({ targetVersion: receipt!.targetVersion });
});
