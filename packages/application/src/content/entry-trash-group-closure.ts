import type { TrashGroupLease, TrashGroupWorkerPort } from "../ports/entry-trash-groups.js";
import type { Clock } from "../ports/infrastructure.js";
import { siteBuildEvent } from "../ports/outbox.js";

export function finalizeTrashGroup(
  groups: Pick<TrashGroupWorkerPort, "closeTrashGroup">,
  lease: TrashGroupLease,
  clock: Clock,
) {
  const now = clock.now();
  return groups.closeTrashGroup(
    lease,
    siteBuildEvent({
      reason: "publication",
      requestedBy: lease.actorId,
      requestedAt: now,
      publishedSnapshotId: null,
    }),
    now,
  );
}
