import {
  newPublicationSchedule,
  scheduleReplay,
  type ScheduleDecision,
  type StorePublicationSchedule,
  type PreparedPublication,
  type CancelAppointment,
} from "@lacecms/application";
import { activeEntrySql } from "../shared/entry-membership.js";
import type { WritePlan, WritePlanSql } from "../write-plan/plan.js";
import { ACTIVE_ADMIN } from "./group-admission.js";
import {
  publicationResultEntry,
  publishWritePlan,
  type PublicationGuardMiss,
} from "./write-plan.js";
import { scheduleValue } from "./schedule-row.js";

export function inspection(entryId: string, actorId: string) {
  return {
    sql: `select (${ACTIVE_ADMIN}) as authorized,e.id as active_id,s.* from (select 1)
 left join content_entries e on e.id=? and ${activeEntrySql("e")}
 left join entry_publication_schedules s on s.entry_id=e.id`,
    params: [actorId, entryId],
  };
}
export function inspected(row: Record<string, unknown>) {
  if (!row.authorized) return "forbidden" as const;
  if (!row.active_id) return "missing" as const;
  return row.entry_id ? scheduleValue(row) : null;
}

export function candidateGuard(prepared: PreparedPublication): WritePlanSql {
  const { entry, structureHash, projectionHash } = prepared;
  return {
    sql: "exists(select 1 from content_models m join content_entries e on e.model_key=m.key where e.id=? and m.key=? and m.kind=? and m.structure_hash=? and m.projection_hash=?)",
    params: [entry.id, entry.model.key, entry.model.kind, structureHash, projectionHash],
  };
}

/** Draft media can be retired between application validation and admission. */
export function guardScheduleMedia(
  plan: WritePlan<PublicationGuardMiss>,
  draftId: string,
): WritePlan<PublicationGuardMiss | { kind: "media" }> {
  const media = {
    sql: `not exists(select 1 from content_media_references r left join media m on m.id=r.media_id
  where r.snapshot_id=? and (m.id is null or m.status<>'active'))`,
    params: [draftId],
  };
  return {
    ...plan,
    admission: {
      sql: `(${plan.admission.sql}) and ${media.sql}`,
      params: [...plan.admission.params, ...media.params],
    },
    diagnostics: {
      ...plan.diagnostics,
      media: { sql: `select (${media.sql}) as ok`, params: media.params },
    },
    diagnose: (rows) =>
      !(rows.media![0] as { ok: number }).ok && (rows.revision![0] as { valid: number }).valid
        ? { kind: "media" }
        : plan.diagnose(rows),
  };
}

export function scheduleIssue(miss: PublicationGuardMiss | { kind: "media" }) {
  switch (miss.kind) {
    case "route":
      return "route_conflict";
    case "media":
    case "links":
      return "dependency_unavailable";
    case "reference-issues":
      return miss.issues.some((issue) => issue.code.startsWith("reference_target_"))
        ? "dependency_unavailable"
        : "invalid_draft";
    default:
      return null;
  }
}

export function managementPlan(
  input: StorePublicationSchedule | CancelAppointment,
  prepared?: PreparedPublication,
): WritePlan<ScheduleDecision> {
  const { entryId, expectedVersion, command, version, now } = input;
  const pending = "requestedAt" in input ? newPublicationSchedule(input) : null;
  const base =
    prepared &&
    guardScheduleMedia(
      publishWritePlan(
        prepared.command,
        prepared.entry,
        publicationResultEntry(prepared.entry, prepared.command, "admin"),
        [],
      ),
      prepared.entry.draft.id,
    );
  const config = prepared ? candidateGuard(prepared) : { sql: "1", params: [] };
  const match =
    expectedVersion === null
      ? {
          sql: "not exists(select 1 from entry_publication_schedules where entry_id=?)",
          params: [entryId],
        }
      : {
          sql: `exists(select 1 from entry_publication_schedules where entry_id=? and version=? ${pending ? "" : "and state='pending'"} and not (actor_id=? and request_key=?))`,
          params: [entryId, expectedVersion, command.actorId, command.requestKey],
        };
  const management = {
    sql: `(${ACTIVE_ADMIN}) and exists(select 1 from content_entries e where e.id=? and ${activeEntrySql("e")}) and (${match.sql}) and (${config.sql})`,
    params: [command.actorId, entryId, ...match.params, ...config.params],
  };
  return {
    admission: {
      sql: `(${management.sql}) and (${base?.admission.sql ?? "1"})`,
      params: [...management.params, ...(base?.admission.params ?? [])],
    },
    diagnostics: {
      ...base?.diagnostics,
      management: inspection(entryId, command.actorId),
      eligible: { sql: `select (${management.sql}) as ok`, params: management.params },
    },
    diagnose(rows) {
      const current = inspected(rows.management![0] as Record<string, unknown>);
      if (typeof current === "string") return { kind: current };
      const replay = scheduleReplay(current, command);
      if (replay) return replay;
      if (!base || !(rows.eligible![0] as { ok: number }).ok) return { kind: "conflict" };
      const reason = scheduleIssue(base.diagnose(rows));
      return reason ? { kind: "invalid", reason } : { kind: "conflict" };
    },
    statements: (g) => [
      pending
        ? {
            sql: `insert into entry_publication_schedules
 (entry_id,schedule_id,version,scheduler_id,requested_at,created_at,updated_at,operation,actor_id,request_key,input_digest,process_at,notify_at,state)
 select ?,?,?,?,?,?,?,'schedule',?,?,?,?,?,'pending' where ${g.sql}
 on conflict(entry_id) do update set schedule_id=excluded.schedule_id,version=excluded.version,
 scheduler_id=excluded.scheduler_id,requested_at=excluded.requested_at,created_at=excluded.created_at,
 updated_at=excluded.updated_at,operation='schedule',actor_id=excluded.actor_id,request_key=excluded.request_key,
 input_digest=excluded.input_digest,process_at=excluded.process_at,notify_at=excluded.notify_at,state='pending',
 attempts=0,lease_generation=0,lease_until=null,completed_at=null,revision=null,target_version=null,reason=null`,
            params: [
              entryId,
              pending.scheduleId,
              version,
              command.actorId,
              pending.requestedAt,
              now,
              now,
              command.actorId,
              command.requestKey,
              command.inputDigest,
              pending.processAt,
              pending.notifyAt,
              ...g.params,
            ],
            expectedChanges: 1,
          }
        : {
            sql: `update entry_publication_schedules set state='cancelled',reason='manual',version=?,updated_at=?,completed_at=?,
 operation='cancel',actor_id=?,request_key=?,input_digest=?,lease_until=null,process_at=null,notify_at=null
 where entry_id=? and version=? and state='pending' and ${g.sql}`,
            params: [
              version,
              now,
              now,
              command.actorId,
              command.requestKey,
              command.inputDigest,
              entryId,
              expectedVersion,
              ...g.params,
            ],
            expectedChanges: 1,
          },
      {
        slot: "schedule",
        sql: `select * from entry_publication_schedules where entry_id=? and ${g.sql}`,
        params: [entryId, ...g.params],
      },
    ],
  };
}
