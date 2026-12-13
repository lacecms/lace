import type {
  PreparedPublication,
  PublicationGroupLease,
  PublicationSelection,
  PublicationDiagnostic,
  PublicationMemberState,
} from "@lacecms/application";
import { DomainError } from "@lacecms/domain";
import { activeEntrySql } from "../shared/entry-membership.js";
import type { WritePlan, WritePlanSql } from "../write-plan/plan.js";
import { groupFence, ACTIVE_ADMIN } from "./group-admission.js";
import { publicationResultEntry, publishWritePlan } from "./write-plan.js";
import type { PublicationGuardMiss } from "./write-plan.js";

/** A result here takes precedence over validation performed before the transaction. */
export function memberStatus(
  lease: PublicationGroupLease,
  member: PublicationSelection,
): WritePlanSql {
  return {
    sql: `select case when not ${ACTIVE_ADMIN} then 'AUTHORIZATION_DENIED'
    when e.id is null or d.id is null then 'ENTRY_MISSING'
    when e.model_key<>? then 'COLLECTION_CHANGED'
    when d.revision<>? then 'CONTENT_REVISION_CONFLICT'
    when p.revision=d.revision then 'current' end
    from (select 1) left join content_entries e on e.id=? and ${activeEntrySql("e")}
    left join content_snapshots d on d.id=e.draft_snapshot_id
    left join content_snapshots p on p.id=e.published_snapshot_id`,
    params: [lease.actorId, lease.modelKey, member.revision, member.entryId],
  };
}
export function pendingMember(
  lease: PublicationGroupLease,
  member: PublicationSelection,
  now: number,
) {
  const fence = groupFence(lease, now);
  return {
    sql: `${fence.sql} and exists(select 1 from publication_group_items where group_id=? and entry_id=? and revision=? and state='pending')`,
    params: [...fence.params, lease.groupId, member.entryId, member.revision],
  };
}

// A blocked row becomes runnable when its selected prerequisite has settled.
export const RUNNABLE_ITEM = `i.state='pending' and not exists(select 1 from publication_group_items dep
  where dep.group_id=i.group_id and dep.entry_id=i.blocker and dep.state='pending')`;

export function settleMemberPlan(
  lease: PublicationGroupLease,
  member: PublicationSelection,
  now: number,
  diagnostic?: PublicationDiagnostic,
): WritePlan<PublicationMemberState | null> {
  const status = memberStatus(lease, member);
  const fence = groupFence(lease, now);
  const key = [lease.groupId, member.entryId, member.revision];
  const read = {
    sql: `select state from publication_group_items where group_id=? and entry_id=? and revision=? and ${fence.sql}`,
    params: [...key, ...fence.params],
  };
  return {
    admission: pendingMember(lease, member, now),
    diagnostics: { member: read },
    diagnose: (rows) =>
      (rows.member?.[0] as { state: PublicationMemberState } | undefined)?.state ?? null,
    statements: (g) => [
      {
        sql: `with decision(code) as materialized (${status.sql})
      update publication_group_items set
        state=case when decision.code='current' then 'current'
          when decision.code is null and exists(select 1 from publication_group_items dep where dep.group_id=? and dep.entry_id=? and dep.state='pending')
          and exists(select 1 from publication_group_items i where i.group_id=? and i.entry_id<>? and ${RUNNABLE_ITEM})
          then 'pending' else 'failed' end,
        reason=case when decision.code='current' then null else coalesce(decision.code,?) end,
        field_path=case when decision.code is null then ? end,
        blocker=case when decision.code is null then ? end
      from decision where group_id=? and entry_id=? and (decision.code is not null or ? is not null) and ${g.sql}`,
        params: [
          ...status.params,
          lease.groupId,
          diagnostic?.blocker ?? null,
          lease.groupId,
          member.entryId,
          diagnostic?.reason ?? null,
          diagnostic?.fieldPath ?? null,
          diagnostic?.blocker ?? null,
          ...key.slice(0, 2),
          diagnostic?.reason ?? null,
          ...g.params,
        ],
      },
      { ...read, slot: "member" },
    ],
  };
}

type MemberMiss = PublicationGuardMiss | { kind: "member" } | { kind: "configuration" };

export function publishMemberPlan(
  lease: PublicationGroupLease,
  prepared: PreparedPublication,
  now: number,
): WritePlan<MemberMiss> {
  const { entry, command } = prepared;
  if (
    command.publishedBy.id !== lease.actorId ||
    entry.id !== command.entryId ||
    entry.model.kind !== "collection" ||
    entry.model.key !== lease.modelKey ||
    command.idempotency
  )
    throw new DomainError(
      "CONTENT_INVALID_STATE",
      "Prepared publication does not match its group.",
    );
  const member = { entryId: entry.id, revision: command.expectedRevision };
  const pending = pendingMember(lease, member, now);
  const status = memberStatus(lease, member);
  const eligible = {
    sql: `(${pending.sql}) and (${status.sql}) is null`,
    params: [...pending.params, ...status.params],
  };
  const config = {
    sql: "exists(select 1 from content_models where key=? and kind='collection' and structure_hash=? and projection_hash=?)",
    params: [lease.modelKey, prepared.structureHash, prepared.projectionHash],
  };
  // Only this fenced plan replaces standalone enqueue with a durable row result.
  const input = { ...command, events: [] };
  const plan = publishWritePlan(input, entry, publicationResultEntry(entry, input, "admin"), []);
  return {
    ...plan,
    admission: {
      sql: `(${eligible.sql}) and ${config.sql} and (${plan.admission.sql})`,
      params: [...eligible.params, ...config.params, ...plan.admission.params],
    },
    diagnostics: {
      ...plan.diagnostics,
      member: {
        sql: `select (${eligible.sql}) as eligible,${config.sql} as configured`,
        params: [...eligible.params, ...config.params],
      },
    },
    diagnose: (rows) => {
      const state = rows.member![0] as { eligible: number; configured: number };
      if (!state.eligible) return { kind: "member" };
      if (!state.configured) return { kind: "configuration" };
      return plan.diagnose(rows);
    },
    statements: (g) => [
      ...plan.statements(g),
      {
        checkpoint: "group.published",
        sql: `update publication_group_items set state='published',reason=null,field_path=null,blocker=null where group_id=? and entry_id=? and state='pending' and ${g.sql}`,
        params: [lease.groupId, entry.id, ...g.params],
        expectedChanges: 1,
      },
    ],
  };
}
