import type { TrashGroupLease, TrashGroupWorkerPort } from "@lacecms/application";
import { SITE_BUILD_REQUESTED } from "@lacecms/contracts/outbox";
import {
  enqueueRequests,
  PENDING_BUILD_RECEIPT_SQL,
  PENDING_SITE_BUILD_SQL,
} from "../write-plan/enqueue-events.js";
import { fencedTrashPlan, trashGroupFence } from "./lease.js";

export function closeTrashGroupPlan(
  lease: TrashGroupLease,
  event: Parameters<TrashGroupWorkerPort["closeTrashGroup"]>[1],
  eventId: string,
  now: number,
) {
  if (
    event.type !== SITE_BUILD_REQUESTED ||
    event.payload.reason !== "publication" ||
    event.payload.requestedBy !== lease.actorId ||
    event.requestedAt !== now ||
    event.payload.requestedAt !== now ||
    event.payload.publishedSnapshotId !== null ||
    event.payload.retryOfBuildId !== undefined
  )
    throw new TypeError("Invalid Trash group build request.");

  const fence = trashGroupFence(lease, now);
  const owesBuild = `exists(select 1 from entry_trash_group_items
    where group_id=? and state='moved' and removed_public_version is not null)`;
  // Only unfinished work and the lease gate closure. A committed removal still needs
  // a build if the submitting account lost permission or was removed.
  return fencedTrashPlan(
    {
      sql: `${fence.sql} and not exists(select 1 from entry_trash_group_items where group_id=? and state='pending')
        and exists(select 1 from entry_trash_groups where id=? and
          (action<>'empty' or sequence_cursor=sequence_ceiling))`,
      params: [...fence.params, lease.groupId, lease.groupId],
    },
    (guard) => [
      ...enqueueRequests(
        [event],
        [eventId],
        { sql: `(${guard.sql}) and ${owesBuild}`, params: [...guard.params, lease.groupId] },
        true,
      ).filter((statement) => statement.slot !== "queue"),
      {
        checkpoint: "trash-group.close",
        sql: `update entry_trash_groups set closed_at=?,review_id=null,
          receipt_json=case when ${owesBuild} then (${PENDING_BUILD_RECEIPT_SQL}) end
          where id=? and ${guard.sql}
          and (not ${owesBuild} or exists(select 1 from outbox_events where ${PENDING_SITE_BUILD_SQL}))`,
        params: [now, lease.groupId, eventId, lease.groupId, ...guard.params, lease.groupId],
        expectedChanges: 1,
      },
      {
        slot: "closure",
        sql: "select receipt_json from entry_trash_groups where id=?",
        params: [lease.groupId],
      },
    ],
  );
}
