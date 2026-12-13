import { normalizeTrashRetentionPolicy, TRASH_RETENTION_DAY_MS } from "@lacecms/config";
import type { TrashRetentionPolicy } from "@lacecms/config";
import { unixMilliseconds, type UnixMilliseconds } from "@lacecms/domain";
import type { DueTrashEntry, TrashExpiryPort } from "../ports/entry-trash.js";
import type { Clock } from "../ports/infrastructure.js";

/** Revalidates representability at move time and computes the one persisted deadline. */
export function trashPurgeDeadline(
  policy: TrashRetentionPolicy | undefined,
  movedAt: UnixMilliseconds,
): UnixMilliseconds | null {
  const { retentionDays } = normalizeTrashRetentionPolicy(policy, movedAt);
  return retentionDays === null
    ? null
    : unixMilliseconds(movedAt + retentionDays * TRASH_RETENTION_DAY_MS);
}

/** Resuming cleanup uses the persisted deadline, including an already overdue one. */
export function isTrashPurgeDue(
  policy: TrashRetentionPolicy,
  purgeAt: UnixMilliseconds | null,
  now: UnixMilliseconds,
): boolean {
  return policy.retentionDays !== null && purgeAt !== null && purgeAt <= now;
}

/** Internal entry expiry. The persistence guard checks the selected revision and deadline again. */
export class TrashExpiryUseCases {
  public constructor(
    private readonly clock: Clock,
    private readonly policy: TrashRetentionPolicy,
    private readonly expiry: TrashExpiryPort,
  ) {}

  public async due(limit: number): Promise<readonly DueTrashEntry[]> {
    if (this.policy.retentionDays === null) return [];
    return this.expiry.listDueTrash(this.clock.now(), limit);
  }

  public async purge(entry: DueTrashEntry): Promise<"purged" | "skipped"> {
    const now = this.clock.now();
    if (!isTrashPurgeDue(this.policy, entry.purgeAt, now)) return "skipped";
    return this.expiry.purgeDueTrashEntry({ ...entry, now });
  }
}
