import type { Clock, TrashMaintenance } from "@lacecms/application";
import type { TrashGroupDelivery } from "@lacecms/server";
import type { Delivery, PublicationQueue } from "./publication-queue.js";

export function composeTrashQueue(
  maintenance: TrashMaintenance,
  nextWake: (groupId: string) => Promise<number | undefined>,
  clock: Clock,
  queue: PublicationQueue | undefined,
  logger: { error(event: Record<string, string>): void },
) {
  return {
    async notify(groupId: string) {
      if (!queue) return;
      try {
        await queue.send({ version: 1, type: "trash-group", groupId });
      } catch {
        logger.error({ component: "trash-group", groupId, outcome: "notification_failed" });
      }
    },
    async consume(message: Delivery, delivery: TrashGroupDelivery) {
      const { groupId } = delivery;
      try {
        if ((await maintenance.advanceGroup(groupId)) && queue) {
          const dueAt = await nextWake(groupId);
          if (dueAt !== undefined)
            await queue.send(delivery, {
              delaySeconds: Math.max(0, Math.ceil((dueAt - clock.now()) / 1000)),
            });
        }
        message.ack();
      } catch {
        logger.error({ component: "trash-group", groupId, outcome: "retry" });
        message.retry({ delaySeconds: Math.min(60, 2 ** Math.min(6, message.attempts)) });
      }
    },
  };
}
