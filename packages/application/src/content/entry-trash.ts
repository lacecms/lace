import type { TrashRetentionPolicy } from "@lacecms/config";
import { assertCollectionEntryOperation, auditActor, requirePermission } from "@lacecms/domain";
import type { Actor } from "@lacecms/domain";
import type { ContentEntryReadPort } from "../ports/content.js";
import type {
  MoveToTrashCommand,
  MoveToTrashOutcome,
  PurgeTrashEntryOutcome,
  RestoreTrashEntryOutcome,
  TrashCommandPort,
  TrashEntryRevision,
  TrashListQuery,
  TrashReadPort,
} from "../ports/entry-trash.js";
import type { Clock } from "../ports/infrastructure.js";
import { siteBuildEvent } from "../ports/outbox.js";
import { authorizeContentOperation } from "./authority.js";
import { trashPurgeDeadline } from "./trash-retention.js";

interface EntryTrashDependencies {
  readonly activeEntries: Pick<ContentEntryReadPort, "load">;
  readonly trash: TrashReadPort & TrashCommandPort;
  readonly clock: Clock;
  readonly retention: TrashRetentionPolicy;
}

export type MoveToTrashInput = TrashEntryRevision &
  Pick<MoveToTrashCommand, "linkImpact" | "referenceImpact">;

/** Session boundary for single-entry operations. Persistence owns the atomic write guards. */
export class EntryTrashUseCases {
  public constructor(private readonly dependencies: EntryTrashDependencies) {}

  public async list(actor: Actor, query: TrashListQuery) {
    authorizeContentOperation(actor, "listTrash");
    const now = this.dependencies.clock.now();
    const cleanup = this.dependencies.retention.retentionDays === null ? "paused" : "enabled";
    return { ...(await this.dependencies.trash.listTrash(query)), now, cleanup } as const;
  }

  public async move(actor: Actor, input: MoveToTrashInput): Promise<MoveToTrashOutcome> {
    authorizeContentOperation(actor, "moveToTrash");
    const entry = await this.dependencies.activeEntries.load({ entryId: input.entryId });
    if (entry === null) return { status: "missing" };
    assertCollectionEntryOperation(entry, "delete");
    const publishedSnapshotId = entry.published?.id ?? null;
    if (publishedSnapshotId !== null) requirePermission(actor, "content:publish");

    const deletedAt = this.dependencies.clock.now();
    return this.dependencies.trash.moveToTrash({
      ...input,
      expectedPublishedSnapshotId: publishedSnapshotId,
      deletedAt,
      deletedBy: auditActor(actor),
      purgeAt: trashPurgeDeadline(this.dependencies.retention, deletedAt),
      events:
        publishedSnapshotId === null
          ? []
          : [
              siteBuildEvent({
                reason: "publication",
                requestedAt: deletedAt,
                requestedBy: actor.id,
                publishedSnapshotId,
              }),
            ],
    });
  }

  public async restore(actor: Actor, input: TrashEntryRevision): Promise<RestoreTrashEntryOutcome> {
    authorizeContentOperation(actor, "restoreTrashEntry");
    return this.dependencies.trash.restoreTrashEntry({
      ...input,
      restoredAt: this.dependencies.clock.now(),
      restoredBy: auditActor(actor),
    });
  }

  public async purge(
    actor: Actor,
    input: TrashEntryRevision & { readonly confirmation: string },
  ): Promise<PurgeTrashEntryOutcome> {
    authorizeContentOperation(actor, "purgeTrashEntry");
    return this.dependencies.trash.purgeTrashEntry({
      ...input,
      purgedAt: this.dependencies.clock.now(),
      purgedBy: auditActor(actor),
    });
  }
}
