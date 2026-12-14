import {
  advancePublicationGroup,
  type Clock,
  type ContentUseCases,
  type PublicationGroupAccess,
} from "@lacecms/application";
import type { SqlPublicationGroups } from "@lacecms/db";
import {
  parsePublicationGroupDelivery,
  type PublicationGroupDelivery,
  type TrashGroupDelivery,
} from "@lacecms/server";

export interface PublicationQueue {
  send(
    body: PublicationGroupDelivery | TrashGroupDelivery,
    options?: { delaySeconds: number },
  ): Promise<void>;
}

export interface Delivery {
  readonly body: unknown;
  readonly attempts: number;
  ack(): void;
  retry(options: { delaySeconds: number }): void;
}
export interface PublicationBatch {
  readonly messages: readonly Delivery[];
}

export function composePublicationQueue(
  groups: SqlPublicationGroups,
  content: ContentUseCases,
  clock: Clock,
  queue: PublicationQueue | undefined,
  logger: {
    error(event: Record<string, string>): void;
    info?(event: Record<string, string>): void;
  },
  paused = false,
) {
  async function notify(groupId: string) {
    try {
      await queue!.send({ version: 1, groupId });
    } catch {
      // Admission and the recovery reservation already committed. The due index is durable.
      logger.error({ component: "publication-group", groupId, outcome: "notification_failed" });
    }
  }
  const access: PublicationGroupAccess = {
    page: groups.page.bind(groups),
    ...(queue &&
      !paused && {
        admit: (input, now) => groups.admit(input, now, notify),
      }),
  };

  return {
    access,
    async recover() {
      if (!queue) return;
      for (const groupId of await groups.recoverNotifications(clock.now(), 4))
        await notify(groupId);
    },
    async consume(batch: PublicationBatch) {
      if (!queue) throw new Error("Publication queue unavailable.");
      // Bound work even if the operator changes the consumer batch size.
      const [message, ...rest] = batch.messages;
      for (const extra of rest) extra.retry({ delaySeconds: 1 });
      if (!message) return;
      const delivery = parsePublicationGroupDelivery(message.body);
      if (!delivery) {
        logger.error({ component: "publication-group", outcome: "invalid_delivery" });
        message.ack();
        return;
      }
      const { groupId } = delivery;
      try {
        const lease = await groups.claim(groupId, clock.now());
        if (lease) {
          const closed = await advancePublicationGroup(groups, lease, content, () => clock.now());
          if (closed) {
            const summary = await groups.completionSummary(groupId);
            if (summary)
              logger.info?.({
                component: "publication-group",
                groupId,
                outcome: "closed",
                published: String(summary.published),
                current: String(summary.current),
                failed: String(summary.failed),
                retries: String(summary.retries),
                ...(summary.eventId && {
                  eventId: summary.eventId,
                  targetVersion: String(summary.targetVersion),
                }),
              });
          } else {
            const due = await groups.nextWake(groupId);
            if (due !== undefined) {
              const delaySeconds = Math.max(0, Math.ceil((due - clock.now()) / 1000));
              await queue.send(delivery, { delaySeconds });
            }
          }
        }
        message.ack();
      } catch {
        logger.error({ component: "publication-group", groupId, outcome: "retry" });
        message.retry({ delaySeconds: Math.min(60, 2 ** Math.min(6, message.attempts)) });
      }
    },
  };
}
