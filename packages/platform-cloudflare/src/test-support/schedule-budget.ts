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
