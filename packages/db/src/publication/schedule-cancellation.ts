import type { WritePlanGuard, WritePlanStatement } from "../write-plan/plan.js";

/** Only an admitted lifecycle mutation can cancel work, including a live claim. */
export function cancelPendingSchedule(
  entryId: string,
  reason: "published" | "unpublished" | "trashed",
  now: number,
  guard: WritePlanGuard,
): WritePlanStatement {
  return {
    checkpoint: "schedule.cancel",
    sql: `update entry_publication_schedules set state='cancelled',reason=?,
 version='cancelled-'||schedule_id,updated_at=max(created_at,?),completed_at=max(created_at,?),
 lease_until=null,process_at=null,notify_at=null where entry_id=? and state='pending' and ${guard.sql}`,
    params: [reason, now, now, entryId, ...guard.params],
  };
}
