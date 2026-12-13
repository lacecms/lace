import type {
  TrashGroupFailureReason,
  TrashGroupLease,
  TrashGroupTransition,
} from "@lacecms/application";
import { incomingUsageSql } from "../links/impact-evidence.js";
import { moveTrashStatements } from "../publication/removal-write-plan.js";
import { activeEntrySql, trashActorAuthority } from "../shared/entry-membership.js";
import type { WritePlan, WritePlanSql } from "../write-plan/plan.js";
import { trashGroupPermissions } from "./access.js";
import { graphRevisionSql, moveSourcesSql } from "./evidence.js";
import { trashMemberFence } from "./lease.js";
import { memberReceipt, memberResult } from "./results.js";

/** Compare impact after a graph bump with only earlier verified group removals subtracted.
 * Also prove the outgoing witnesses a successful move will remove for later group members.
 */
function impactChanges(lease: TrashGroupLease, entryId: string): WritePlanSql {
  const columns =
    "target_entry_id,source_entry_id,snapshot_id,kind,phase,locations_hash,usage_count,delivered_count";
  return {
    sql: `with current_group as (select id,review_id from entry_trash_groups where id=?),
    pending(entry_id) as (select entry_id from entry_trash_group_items where group_id=? and state='pending' and entry_id<>?),
    live as materialized (
      ${moveSourcesSql("select ?")}
      union all
      ${moveSourcesSql("select entry_id from pending", "e.id=?")}
    ), expected as materialized (
      select ${columns} from entry_trash_review_sources s
      where s.review_id=(select review_id from current_group)
        and (s.target_entry_id=? or (s.target_entry_id in pending and s.source_entry_id=?))
        and not exists(select 1 from entry_trash_group_items moved
          where moved.group_id=(select id from current_group) and moved.entry_id=s.source_entry_id and moved.state='moved')
    ), added as (select * from live except select * from expected),
    removed as (select * from expected except select * from live)
    select case when exists(select 1 from added where kind='typed-reference' union all select 1 from removed where kind='typed-reference')
      then 1 else 0 end +
      case when exists(select 1 from added where kind='url-link' union all select 1 from removed where kind='url-link')
      then 2 else 0 end`,
    params: [lease.groupId, lease.groupId, entryId, entryId, entryId, entryId, entryId],
  };
}

const moveMisses = [
  null,
  "AUTHORIZATION_DENIED",
  "ENTRY_MISSING",
  "CONTENT_REVISION_CONFLICT",
  "CONTENT_INVALID_STATE",
  "CONTENT_REFERENCES_IN_USE",
  "CONTENT_REFERENCE_IMPACT_CHANGED",
  "CONTENT_LINK_IMPACT_CHANGED",
] as const satisfies readonly (TrashGroupFailureReason | null)[];

export function moveTrashMemberPlan(
  lease: TrashGroupLease,
  transition: Extract<TrashGroupTransition, { action: "move" }>,
  now: number,
): WritePlan<TrashGroupFailureReason | null> {
  const { member } = transition.work;
  const { entryId, publishedSnapshotId } = member;
  const fence = trashMemberFence(lease, entryId, now, member);
  const authority = trashActorAuthority(
    lease.actorId,
    trashGroupPermissions("move", publishedSnapshotId !== null),
  );
  const blockers = incomingUsageSql("reference", "published");
  const impact = impactChanges(lease, entryId);
  const admissionOutcome = {
    sql: `with target as materialized (
      select d.revision,e.published_snapshot_id,e.model_key,e.singleton_key,m.kind
      from content_entries e join content_snapshots d on d.id=e.draft_snapshot_id
      join content_models m on m.key=e.model_key where e.id=? and ${activeEntrySql("e")}
    ) select case
    when not (${fence.sql}) or not exists(select 1 from entry_trash_review_items i
      join entry_trash_groups g on g.review_id=i.review_id
      where g.id=? and i.entry_id=? and i.published_snapshot_id is ?) then 2
    when not (${authority.sql}) then 3
    when not exists(select 1 from target) then 4
    when not exists(select 1 from target where revision=? and revision<9007199254740991
      and published_snapshot_id is ? and model_key=?) then 5
    when not exists(select 1 from target where singleton_key is null and kind='collection') then 6
    when exists(${blockers}) then 7
    when ${graphRevisionSql}=(select graph_revision from entry_trash_groups where id=?) then 1
    else case (${impact.sql}) when 0 then 1 when 2 then 9 else 8 end end`,
    params: [
      entryId,
      ...fence.params,
      lease.groupId,
      entryId,
      publishedSnapshotId,
      ...authority.params,
      member.expectedRevision,
      publishedSnapshotId,
      member.modelKey,
      entryId,
      entryId,
      lease.groupId,
      ...impact.params,
    ],
  };
  return {
    admission: { sql: `(${admissionOutcome.sql})=1`, params: admissionOutcome.params },
    admissionOutcome,
    diagnoseOutcome: (result) => moveMisses[result - 2]!,
    diagnostics: {},
    diagnose() {
      throw new Error("Missing atomic Trash move outcome.");
    },
    statements: (g) => [
      ...moveTrashStatements(
        { entryId, actorId: lease.actorId, deletedAt: now, purgeAt: transition.purgeAt },
        publishedSnapshotId,
        g,
      ),
      {
        sql: `update entry_trash_groups set graph_revision=graph_revision+1 where id=? and ${g.sql}`,
        params: [lease.groupId, ...g.params],
        expectedChanges: 1,
      },
      memberResult(
        lease,
        entryId,
        g,
        publishedSnapshotId === null
          ? "state='moved'"
          : "state='moved',removed_public_version=(select version from published_state where singleton_key=1)",
      ),
      memberReceipt(lease.groupId, entryId),
    ],
  };
}
