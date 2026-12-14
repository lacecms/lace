import { ConfigurationError, type TrashRetentionPolicy } from "@lacecms/config";
import type {
  TrashGroupItem,
  TrashGroupLease,
  TrashGroupTransition,
  TrashGroupExecutionPort,
} from "../ports/entry-trash-groups.js";
import type { Clock } from "../ports/infrastructure.js";
import { isTransientStorageFailure } from "./storage-retry.js";
import { trashPurgeDeadline } from "./trash-retention.js";

export type TrashMemberProgress =
  | { readonly status: "no-member" | "lease-lost" }
  | { readonly status: "member"; readonly item: TrashGroupItem };

/** Process one group member under a caller-held lease. */
export async function processSelectedTrashMember(
  groups: Pick<
    TrashGroupExecutionPort,
    "nextTrashMember" | "commitTrashMember" | "failTrashMember" | "retryTrashMember"
  >,
  lease: TrashGroupLease,
  policy: TrashRetentionPolicy,
  clock: Clock,
): Promise<TrashMemberProgress> {
  const work = await groups.nextTrashMember(lease, clock.now());
  if (!work) return { status: "no-member" };

  let item: TrashGroupItem | null;
  try {
    const now = clock.now();
    const transition: TrashGroupTransition =
      work.action === "move"
        ? { action: work.action, work, purgeAt: trashPurgeDeadline(policy, now) }
        : work;
    item = await groups.commitTrashMember(lease, transition, now);
  } catch (error) {
    if (error instanceof ConfigurationError) {
      item = await groups.failTrashMember(
        lease,
        work.member.entryId,
        "CONTENT_INVALID_STATE",
        clock.now(),
      );
    } else {
      if (!isTransientStorageFailure(error)) throw error;
      // The retry is fenced to a pending member. A lost commit response leaves the result intact.
      item = await groups.retryTrashMember(lease, work.member.entryId, clock.now());
    }
  }
  return item ? { status: "member", item } : { status: "lease-lost" };
}
