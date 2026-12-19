import { expect, vi } from "vitest";
import {
  ContentUseCases,
  PublicationScheduleUseCases,
  processPublicationSchedule,
  contentModelRoute,
} from "@lacecms/application";
import type { RuntimeConfigProjection } from "@lacecms/config";
import { CLOUDFLARE_LIST_QUERY_LIMITS } from "@lacecms/content";
import { actorId, unixMilliseconds } from "@lacecms/domain";
import { D1ContentRepository } from "../repository/repository.js";
import type { D1Database } from "../d1/database.js";
import { measureInvocation } from "./invocation-budget.js";
import { object, string } from "./json.js";
import { type createWorkerFixture, origin } from "./worker-harness.js";
import { enabledSchedules, message } from "./schedule-queue.js";
import { countingD1 } from "./d1-test-harness.js";

export async function measureScheduledPublication(
  db: D1Database,
  config: RuntimeConfigProjection,
  entryId: string,
) {
  const counted = countingD1(db);
  const onOutboxWork = vi.fn();
  const repository = new D1ContentRepository(
    counted.binding,
    (key) => {
      const model = config.content.find((m) => m.key === key);
      return model ? contentModelRoute(model) : undefined;
    },
    { onOutboxWork },
  );
  const user = await db.prepare("select id from user where role='admin'").first<{ id: string }>();
  const actor = { id: actorId(user!.id), role: "admin" } as const;
  let time = Date.now();
  const clock = { now: () => unixMilliseconds(time) };
  const idGenerator = { next: () => crypto.randomUUID() };
  const content = new ContentUseCases({
    content: repository,
    media: repository,
    config,
    clock,
    idGenerator,
    listQueryLimits: CLOUDFLARE_LIST_QUERY_LIMITS,
  });
  const schedules = repository.publicationSchedules;
  const manager = new PublicationScheduleUseCases(
    schedules,
    content,
    clock,
    idGenerator,
    () => true,
  );
  const measure = <T>(name: string, run: () => Promise<T>) =>
    measureInvocation("SP2 " + name, counted.stats, run);
  const pending = await measure("maximum admission", () =>
    manager.manage(actor, {
      operation: "schedule",
      entryId,
      expectedVersion: null,
      requestedAt: time + 10,
      requestKey: "schedule",
      revision: 1,
      acknowledgeLatest: true,
    }),
  );
  if (pending.kind !== "accepted") throw Error("Admission failed: " + pending.kind);
  const processOne = () =>
    processPublicationSchedule(schedules, pending.schedule.scheduleId, content, clock);
  time += 10;
  await db
    .prepare(`create trigger reject_schedule before update on entry_publication_schedules when new.state='published'
 begin select raise(abort,'D1_ERROR: overloaded'); end`)
    .run();
  expect(await measure("maximum rollback and retry", processOne)).toBe("pending");
  expect(onOutboxWork).not.toHaveBeenCalled();
  await db.prepare("drop trigger reject_schedule").run();
  time += 60_000;
  expect(await measure("maximum publication", processOne)).toBe("published");
  expect(await measure("duplicate delivery", processOne)).toBe("skipped");
  expect(onOutboxWork).toHaveBeenCalledTimes(1);
}

/** Count the HTTP command and the complete Queue invocations separately, including failed batches. */
export async function measureScheduleQueue(
  f: Awaited<ReturnType<typeof createWorkerFixture>>,
  entryId: string,
) {
  const db = f.local.database;
  const counted = countingD1(db);
  const env = {
    ...f.env,
    ...enabledSchedules,
    DB: counted.binding,
    PUBLICATION_QUEUE: { send: vi.fn() },
  };
  const runtime = f.worker.runtime(env);
  const repo = runtime.repository;
  const before = await repo.publishedContentVersion();
  const measure = <T>(name: string, run: () => Promise<T>) =>
    measureInvocation("SP4 " + name, counted.stats, run);
  const id = await measure("maximum PUT", async () => {
    const response = await f.worker.fetch(
      new Request(origin + "/api/v1/admin/entries/" + entryId + "/publication-schedule", {
        method: "PUT",
        headers: {
          cookie: string(f.cookie),
          origin,
          "content-type": "application/json",
          "idempotency-key": "maximum-schedule",
          "cf-connecting-ip": "203.0.113.190",
        },
        body: JSON.stringify({
          expectedRevision: 1,
          expectedVersion: null,
          requestedAt: new Date(f.now() + 10000).toISOString(),
          acknowledgeLatest: true,
        }),
      }),
      env,
      f.ctx,
    );
    const result = object(await response.json());
    await f.settle();
    expect(response.status, JSON.stringify(result)).toBe(200);
    return string(object(result.schedule).scheduleId);
  });
  const deliver = async () => {
    const msg = message(id);
    await f.worker.queue({ messages: [msg] }, env, f.ctx);
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(msg.retry).not.toHaveBeenCalled();
  };
  f.advance(11000);
  const media = vi.spyOn(runtime.deletionDispatcher, "runOnce");
  const run = runtime.buildDispatcher.runOnce.bind(runtime.buildDispatcher);
  const build = vi.spyOn(runtime.buildDispatcher, "runOnce");
  await db
    .prepare(
      "create trigger fail_last before update on entry_publication_schedules when new.state='published' begin select raise(abort,'D1_ERROR: overloaded'); end",
    )
    .run();
  await measure("maximum rollback and retry", deliver);
  expect(await repo.publishedContentVersion()).toBe(before);
  expect(await repo.publicationSchedules.summary(id)).toMatchObject({
    state: "pending",
    attempts: 1,
  });
  expect(media).not.toHaveBeenCalled();
  expect(build).not.toHaveBeenCalled();
  await db.prepare("drop trigger fail_last").run();
  for (const key of ["delete-a", "delete-b"]) {
    await db
      .prepare(
        "insert into media(id,storage_key,filename,mime_type,size,width,height,metadata_json,status,created_by,created_at,updated_at) values (?,?,'x.png','image/png',1,1,1,'{}','deleting','admin',1,1)",
      )
      .bind(key, "media/" + key)
      .run();
    await db
      .prepare(
        "insert into outbox_events(id,type,payload_json,attempts,available_at,created_at) values (?,'media.delete.requested',?,0,1,1)",
      )
      .bind(key, JSON.stringify({ mediaId: key }))
      .run();
  }
  f.advance(61000);
  const triggers = f.triggers.length;
  // Simulate the production debounce wait without sleeping. Run the real dispatcher.
  build.mockImplementationOnce(async (limit) => {
    f.advance(6000);
    await run(limit);
  });
  await measure("maximum successful delivery", deliver);
  expect(await repo.publicationSchedules.summary(id)).toMatchObject({
    state: "published",
    targetVersion: before + 1,
    attempts: 2,
  });
  expect(f.triggers).toHaveLength(triggers + 1);
  const remaining = () =>
    db.prepare("select count(*) n from media where id in ('delete-a','delete-b')").first();
  expect(await remaining()).toEqual({ n: 1 });
  await measure("duplicate", deliver);
  expect(media).toHaveBeenCalledOnce();
  expect(build).toHaveBeenCalledOnce();
  media.mockRestore();
  build.mockRestore();
  await measure("outbox recovery", () => f.worker.scheduled({}, env, f.ctx));
  expect(await remaining()).toEqual({ n: 0 });
}
