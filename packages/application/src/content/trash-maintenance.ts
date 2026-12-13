import type { TrashRetentionPolicy } from "@lacecms/config";
import type { TrashGroupWorkerPort } from "../ports/entry-trash-groups.js";
import type { TrashExpiryPort } from "../ports/entry-trash.js";
import type { Clock } from "../ports/infrastructure.js";
import { finalizeTrashGroup } from "./entry-trash-group-closure.js";
import { processSelectedTrashMember } from "./entry-trash-member.js";
import { TrashExpiryUseCases } from "./trash-retention.js";

interface TrashMaintenanceInput {
  readonly groups: TrashGroupWorkerPort;
  readonly expiry: TrashExpiryPort;
  readonly retention: TrashRetentionPolicy;
  readonly clock: Clock;
  readonly logger: {
    error(event: Record<string, string>): void;
    info?(event: Record<string, string>): void;
  };
}

const expiredRowLimit = 100;

export class TrashMaintenance {
  private readonly expiry: TrashExpiryUseCases;

  public constructor(private readonly input: TrashMaintenanceInput) {
    this.expiry = new TrashExpiryUseCases(input.clock, input.retention, input.expiry);
  }

  /** One member or closure. Returns whether to hand off a continuation. */
  public async advanceGroup(groupId: string): Promise<boolean> {
    const { groups, clock, retention, logger } = this.input;
    const lease = await groups.claimTrashGroup(groupId, clock.now());
    if (!lease) return false;
    const progress = await processSelectedTrashMember(groups, lease, retention, clock);
    if (progress.status === "member") {
      if (progress.item.status === "failed")
        logger.info?.({
          component: "trash-group",
          groupId,
          actorId: lease.actorId,
          action: lease.action,
          entryId: progress.item.entryId,
          reason: progress.item.reason,
        });
      // A member's stored retry may already have released this generation with backoff.
      await groups.releaseTrashGroup(lease, clock.now());
      return true;
    }
    if (progress.status === "lease-lost") return false;
    const closure = await finalizeTrashGroup(groups, lease, clock);
    if (closure.status === "closed")
      logger.info?.({
        component: "trash-group",
        groupId,
        actorId: lease.actorId,
        action: lease.action,
        outcome: "closed",
        ...(closure.build && {
          eventId: closure.build.eventId,
          targetVersion: String(closure.build.targetVersion),
        }),
      });
    return false;
  }

  public async advanceDueGroup(): Promise<void> {
    let groupId: string | undefined;
    try {
      [groupId] = await this.input.groups.dueTrashGroups(this.input.clock.now(), 1);
      if (groupId !== undefined) await this.advanceGroup(groupId);
    } catch {
      // On an uncertain commit the lease can expire and the next poll observes durable progress.
      this.input.logger.error({
        component: "trash-group",
        ...(groupId && { groupId }),
        outcome: "interrupted",
      });
    }
  }

  public async cleanup(dueEntryLimit: number): Promise<void> {
    const { groups, clock, logger } = this.input;
    try {
      await groups.pruneTrashReviews(clock.now(), expiredRowLimit);
    } catch {
      logger.error({ component: "trash-maintenance", outcome: "review_cleanup_failed" });
    }
    try {
      await groups.pruneTrashGroupResults(clock.now(), expiredRowLimit);
    } catch {
      logger.error({ component: "trash-maintenance", outcome: "result_cleanup_failed" });
    }
    let due;
    try {
      due = await this.expiry.due(dueEntryLimit);
    } catch {
      logger.error({ component: "trash-maintenance", outcome: "due_lookup_failed" });
      return;
    }
    const oldest = due[0];
    if (!oldest) return;
    const oldestDueAt = String(oldest.purgeAt);
    let purged = 0;
    let skipped = 0;
    let failed = 0;
    for (const entry of due) {
      try {
        if ((await this.expiry.purge(entry)) === "purged") purged++;
        else skipped++;
      } catch {
        failed++;
        logger.error({
          component: "trash-maintenance",
          outcome: "purge_failed",
          oldestDueAt,
          entryId: entry.entryId,
        });
      }
    }
    logger.info?.({
      component: "trash-maintenance",
      outcome: "sweep",
      oldestDueAt,
      purged: String(purged),
      skipped: String(skipped),
      failed: String(failed),
    });
  }
}
