import type { OutboxEventRequest, PublicationGroupLease } from "@lacecms/application";
import { SITE_BUILD_REQUESTED } from "@lacecms/contracts/outbox";
import { enqueueRequests, PENDING_SITE_BUILD_SQL } from "../write-plan/enqueue-events.js";
import type { WritePlan } from "../write-plan/plan.js";
import { groupFence } from "./group-admission.js";

export function closePublicationGroupPlan(
  lease: PublicationGroupLease,
  event: OutboxEventRequest,
  eventId: string,
  now: number,
): WritePlan<null> {
  if (
    event.type !== SITE_BUILD_REQUESTED ||
    event.payload.reason !== "publication" ||
    event.payload.requestedBy !== lease.actorId ||
    event.payload.requestedAt !== now ||
    event.payload.publishedSnapshotId !== null ||
    event.payload.retryOfBuildId !== undefined
  )
    throw new TypeError("Invalid group publication build request.");
  const fence = groupFence(lease, now);
  const owesBuild =
    "exists(select 1 from publication_group_items where group_id=? and state='published')";
  return {
    admission: {
      sql: `${fence.sql} and not exists(select 1 from publication_group_items where group_id=? and state='pending')`,
      params: [...fence.params, lease.groupId],
    },
    diagnostics: {},
    diagnose: () => null,
    statements: (g) => {
      const enqueue = enqueueRequests(
        [event],
        [eventId],
        { sql: `(${g.sql}) and ${owesBuild}`, params: [...g.params, lease.groupId] },
        true,
      );
      return [
        ...enqueue.filter((s) => s.slot !== "queue"),
        {
          checkpoint: "group.close",
          sql: `update publication_groups set closed_at=?,receipt_json=case when ${owesBuild} then
          (select json_object('eventId',id,'targetVersion',json_extract(payload_json,'$.targetVersion'),
            'coalesced',json(case when id=? then 'false' else 'true' end)) from outbox_events where ${PENDING_SITE_BUILD_SQL}) end
          where id=? and ${g.sql} and (not ${owesBuild} or exists(select 1 from outbox_events where ${PENDING_SITE_BUILD_SQL}))`,
          params: [now, lease.groupId, eventId, lease.groupId, ...g.params, lease.groupId],
          expectedChanges: 1,
        },
      ];
    },
  };
}
