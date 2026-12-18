import type {
  ScheduleLease,
  ScheduleObservation,
  ScheduleCandidateFailure,
} from "@lacecms/application";
import { activeEntrySql } from "../shared/entry-membership.js";
import { ACTIVE_ADMIN } from "./group-admission.js";

export function ownedSchedule(lease: ScheduleLease, now: number) {
  return {
    sql: `entry_id=? and schedule_id=? and version=? and scheduler_id=? and state='pending'
 and lease_generation=? and lease_until>? and requested_at<=?
 and exists(select 1 from content_entries e where e.id=entry_id and ${activeEntrySql("e")})`,
    params: [
      lease.entryId,
      lease.scheduleId,
      lease.version,
      lease.schedulerId,
      lease.leaseGeneration,
      now,
      now,
    ],
  };
}

/** A stale candidate returns no row. Only a still-owned lease may then defer. */
export function settleCandidate(
  lease: ScheduleLease,
  observed: ScheduleObservation,
  reason: ScheduleCandidateFailure | null,
  now: number,
  version: string,
) {
  const guard = ownedSchedule(lease, now);
  return {
    sql: `with decision(code) as materialized (
 select case when not ${ACTIVE_ADMIN} then 'authority_lost'
 when p.revision=d.revision then 'current' else ? end
 from content_entries e join content_snapshots d on d.id=e.draft_snapshot_id
 left join content_snapshots p on p.id=e.published_snapshot_id
 join content_models m on m.key=e.model_key
 where e.id=? and d.id=? and d.revision=? and m.key=? and m.structure_hash=? and m.projection_hash=?)
 update entry_publication_schedules set
 state=case when decision.code='current' then 'current' else 'failed' end,
 reason=case when decision.code<>'current' then decision.code end,
 revision=case when decision.code='current' then ? end,
 completed_at=?,updated_at=?,version=?,lease_until=null,process_at=null,notify_at=null
 from decision where decision.code is not null and ${guard.sql} returning state`,
    params: [
      lease.schedulerId,
      reason,
      lease.entryId,
      observed.draftId,
      observed.revision,
      observed.modelKey,
      observed.structureHash,
      observed.projectionHash,
      observed.revision,
      now,
      now,
      version,
      ...guard.params,
    ],
  };
}

export function exhaustSchedule(
  now: number,
  version: string,
  guard: { sql: string; params: readonly unknown[] },
) {
  return {
    sql: `update entry_publication_schedules set state='failed',reason='attempts_exhausted',completed_at=?,updated_at=?,version=?,
 lease_until=null,process_at=null,notify_at=null where attempts>=5 and ${guard.sql} returning state`,
    params: [now, now, version, ...guard.params],
  };
}
