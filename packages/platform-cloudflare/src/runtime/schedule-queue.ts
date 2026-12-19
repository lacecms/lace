import type { SqlPublicationSchedules } from "@lacecms/db";
import type { PublicationScheduleDelivery } from "@lacecms/server";
import { deliverPublicationSchedule, type Clock, type ContentUseCases } from "@lacecms/application";
import type { Delivery, PublicationQueue } from "./publication-queue.js";

export function composeScheduleQueue(
  schedules: SqlPublicationSchedules,
  content: ContentUseCases,
  clock: Clock,
  queue: PublicationQueue | undefined,
  logger: {
    info?(event: Record<string, string>): void;
    error(event: Record<string, string>): void;
  },
) {
  return {
    async consume(message: Delivery, delivery: PublicationScheduleDelivery) {
      if (queue) {
        try {
          await deliverPublicationSchedule(schedules, delivery.scheduleId, content, clock, logger);
        } catch {
          logger.error({ component: "publication-schedule", outcome: "retry" });
          message.retry({ delaySeconds: Math.min(60, 2 ** Math.min(6, message.attempts)) });
          return;
        }
      }
      message.ack();
    },
    async recover() {
      if (!queue) return;
      for (const scheduleId of await schedules.reserveNotifications(clock.now())) {
        try {
          await queue.send({ version: 1, type: "publication-schedule", scheduleId });
        } catch {
          logger.error({
            component: "publication-schedule",
            scheduleId,
            outcome: "notification_failed",
          });
        }
      }
    },
  };
}
