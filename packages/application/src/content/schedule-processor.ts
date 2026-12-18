import { actorId, contentEntryId } from "@lacecms/domain";
import type { ScheduleProcessingPort, ScheduleProgress } from "../ports/schedule-commands.js";
import type { Clock } from "../ports/infrastructure.js";
import type { ContentUseCases } from "./use-cases.js";
import { isTransientStorageFailure } from "./storage-retry.js";

/** One delivery. The appointment is the only source of entry and publisher identity. */
export async function processPublicationSchedule(
  schedules: ScheduleProcessingPort,
  scheduleId: string,
  content: Pick<ContentUseCases, "prepareScheduledPublication">,
  clock: Clock,
): Promise<ScheduleProgress> {
  const lease = await schedules.claim(scheduleId, clock.now());
  if (!lease) return schedules.recover(scheduleId, clock.now());
  try {
    // This role permits candidate preparation only. Storage rechecks the live account at commit.
    const actor = { id: actorId(lease.schedulerId), role: "admin" } as const;
    const candidate = await content.prepareScheduledPublication(
      actor,
      contentEntryId(lease.entryId),
    );
    if (candidate.kind === "ready")
      return await schedules.publish(lease, candidate.prepared, clock);
    if (candidate.kind === "conflict") return await schedules.retry(lease, clock.now());
    return await schedules.settle(lease, candidate.observed, candidate.reason, clock);
  } catch (error) {
    // A transport failure can follow a successful commit. Never re-submit the snapshot.
    const current = await schedules.load(lease.entryId);
    if (current?.scheduleId !== scheduleId) return "skipped";
    if (current.state !== "pending") return current.state;
    if (
      current.version !== lease.version ||
      current.leaseGeneration !== lease.leaseGeneration ||
      current.leaseUntil === null ||
      current.leaseUntil <= clock.now()
    )
      return "skipped";
    if (!isTransientStorageFailure(error)) throw error;
    return schedules.retry(lease, clock.now());
  }
}
