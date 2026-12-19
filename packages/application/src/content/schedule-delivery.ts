import type { Clock } from "../ports/infrastructure.js";
import type {
  ScheduleProcessingPort,
  ScheduleExecutionSummaryPort,
} from "../ports/schedule-commands.js";
import { processPublicationSchedule } from "./schedule-processor.js";
import type { ContentUseCases } from "./use-cases.js";

export async function deliverPublicationSchedule(
  schedules: ScheduleProcessingPort & ScheduleExecutionSummaryPort,
  scheduleId: string,
  content: Pick<ContentUseCases, "prepareScheduledPublication">,
  clock: Clock,
  logger: {
    info?(entry: Record<string, string>): void;
    error(entry: Record<string, string>): void;
  },
) {
  const progress = await processPublicationSchedule(schedules, scheduleId, content, clock);
  if (progress === "skipped") return progress;
  const component = "publication-schedule";
  try {
    const row = await schedules.summary(scheduleId);
    if (!row || row.scheduleId !== scheduleId || row.state !== progress) {
      logger.error({ component, outcome: "summary_unavailable" });
    } else {
      const { attempts, requestedAt, completedAt, processAt, reason, targetVersion } = row;
      logger.info?.({
        component,
        scheduleId: row.scheduleId,
        outcome: row.state,
        requestedAt: String(requestedAt),
        overdueMs: String(Math.max(0, (completedAt ?? clock.now()) - requestedAt)),
        attempts: String(attempts),
        retries: String(Math.max(0, attempts - 1)),
        ...(processAt !== null && { nextRetryAt: String(processAt) }),
        ...(completedAt !== null && { completedAt: String(completedAt) }),
        ...(reason && { reason }),
        ...(targetVersion !== null && { targetVersion: String(targetVersion) }),
      });
    }
  } catch {
    // A lost summary or a broken log sink must never replay a committed operation.
    try {
      logger.error({ component, outcome: "summary_unavailable" });
    } catch {
      /* best effort */
    }
  }
  return progress;
}
