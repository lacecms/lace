import {
  siteBuildEvent,
  type ScheduleLease,
  type PreparedPublication,
  type ScheduleCandidateFailure,
} from "@lacecms/application";
import { unixMilliseconds, DomainError } from "@lacecms/domain";
import type { WritePlan } from "../write-plan/plan.js";
import { ownedSchedule } from "./schedule-settlement.js";
import { candidateGuard, scheduleIssue, guardScheduleMedia } from "./schedule-management.js";
import { ACTIVE_ADMIN } from "./group-admission.js";
import { publicationPlan, publicationResultEntry } from "./write-plan.js";

export function scheduledPlan(
  lease: ScheduleLease,
  prepared: PreparedPublication,
  now: number,
  version: string,
  eventId: string,
): WritePlan<ScheduleCandidateFailure | null> {
  const { entry, command } = prepared;
  if (
    entry.id !== lease.entryId ||
    command.entryId !== entry.id ||
    command.expectedRevision !== entry.draft.revision ||
    command.publishedBy.id !== lease.schedulerId ||
    command.idempotency
  )
    throw new DomainError(
      "CONTENT_INVALID_STATE",
      "Scheduled publication does not match the claimed entry.",
    );
  const guard = ownedSchedule(lease, now);
  const config = candidateGuard(prepared);
  const eligible = {
    sql: `exists(select 1 from entry_publication_schedules where ${guard.sql})
 and ${ACTIVE_ADMIN} and ${config.sql}
 and not exists(select 1 from content_entries e join content_snapshots p on p.id=e.published_snapshot_id where e.id=? and p.revision=?)`,
    params: [...guard.params, lease.schedulerId, ...config.params, entry.id, entry.draft.revision],
  };
  const input = {
    ...command,
    publishedAt: unixMilliseconds(now),
    events: [
      siteBuildEvent({
        reason: "publication",
        requestedAt: now,
        requestedBy: lease.schedulerId,
        publishedSnapshotId: command.publishedSnapshotId,
      }),
    ],
  };
  const base = guardScheduleMedia(
    publicationPlan(
      input,
      entry,
      publicationResultEntry(entry, input, "admin"),
      [eventId],
      "scheduled",
    ),
    entry.draft.id,
  );
  return {
    admission: {
      sql: `(${eligible.sql}) and (${base.admission.sql})`,
      params: [...eligible.params, ...base.admission.params],
    },
    diagnostics: {
      ...base.diagnostics,
      eligible: { sql: `select (${eligible.sql}) as ok`, params: eligible.params },
    },
    diagnose: (rows) =>
      (rows.eligible![0] as { ok: number }).ok ? scheduleIssue(base.diagnose(rows)) : null,
    statements: (g) => [
      ...base.statements(g),
      {
        checkpoint: "schedule.published",
        expectedChanges: 1,
        sql: `update entry_publication_schedules set state='published',completed_at=?,updated_at=?,version=?,revision=?,
 target_version=(select version from published_state where singleton_key=1),process_at=null,notify_at=null,lease_until=null
 where ${guard.sql} and ${g.sql}`,
        params: [now, now, version, entry.draft.revision, ...guard.params, ...g.params],
      },
    ],
  };
}
