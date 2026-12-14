import type {
  AdmitPublicationGroup,
  PublicationAdmission,
  PublicationGroupLease,
} from "@lacecms/application";
import type { WritePlan, WritePlanSql } from "../write-plan/plan.js";
import { activeEntrySql } from "../shared/entry-membership.js";

export const GROUP_RETENTION_MS = 7 * 86_400_000;
export const ACTIVE_ADMIN = "exists(select 1 from user where id=? and role='admin' and disabled=0)";

export function groupFence(lease: PublicationGroupLease, now: number): WritePlanSql {
  return {
    sql: "exists(select 1 from publication_groups where id=? and actor_id=? and model_key=? and generation=? and generation>0 and closed_at is null and due_at>?)",
    params: [lease.groupId, lease.actorId, lease.modelKey, lease.generation, now],
  };
}

export function groupAdmission(
  input: AdmitPublicationGroup,
  id: string,
  digest: string,
  now: number,
): WritePlan<PublicationAdmission> {
  const { actorId, modelKey, requestKey } = input;
  const selection = JSON.stringify(input.selection);
  const cutoff = now - GROUP_RETENTION_MS;
  const live =
    "select id,fingerprint from publication_groups where actor_id=? and request_key=? and (closed_at is null or closed_at>?)";
  const key = [actorId, requestKey, cutoff];
  return {
    admission: {
      sql: `${ACTIVE_ADMIN} and not exists(${live})
      and exists(select 1 from content_models where key=? and kind='collection')
      and not exists(select 1 from json_each(?) j join content_entries e on e.id=j.value->>'entryId'
        where ${activeEntrySql("e")} and e.model_key<>?)`,
      params: [actorId, ...key, modelKey, selection, modelKey],
    },
    diagnostics: {
      authority: { sql: `select ${ACTIVE_ADMIN} as ok`, params: [actorId] },
      prior: { sql: live, params: key },
    },
    diagnose: (rows) => {
      if (!(rows.authority?.[0] as { ok: number } | undefined)?.ok) return { kind: "forbidden" };
      const prior = rows.prior?.[0] as { id: string; fingerprint: string } | undefined;
      if (!prior) return { kind: "invalid" };
      return prior.fingerprint === digest
        ? { kind: "accepted", groupId: prior.id }
        : { kind: "conflict" };
    },
    statements: (g) => [
      {
        sql: `delete from publication_groups where actor_id=? and request_key=? and closed_at<=? and ${g.sql}`,
        params: [...key, ...g.params],
      },
      {
        sql: `insert into publication_groups (id,actor_id,model_key,request_key,fingerprint,created_at,due_at) select ?,?,?,?,?,?,? where ${g.sql}`,
        params: [id, actorId, modelKey, requestKey, digest, now, now, ...g.params],
        expectedChanges: 1,
      },
      {
        checkpoint: "group.items",
        sql: `insert into publication_group_items (group_id,entry_id,ordinal,label,revision,state,reason)
        select ?,j.value->>'entryId',j.key,coalesce(d.title,j.value->>'entryId'),j.value->>'revision',
          case when d.id is null then 'failed' else 'pending' end, case when d.id is null then 'ENTRY_MISSING' end
        from json_each(?) j left join content_entries e on e.id=j.value->>'entryId' and ${activeEntrySql("e")}
        left join content_snapshots d on d.id=e.draft_snapshot_id where ${g.sql}`,
        params: [id, selection, ...g.params],
        expectedChanges: input.selection.length,
      },
    ],
  };
}
