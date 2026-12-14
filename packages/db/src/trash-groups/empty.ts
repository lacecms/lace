import type { TrashGroupLease, TrashGroupTransition } from "@lacecms/application";
import { deleteRetainedEntry } from "../content/trash-write-plan.js";
import { retainedEntrySql, trashActorAuthority } from "../shared/entry-membership.js";
import type { WritePlan } from "../write-plan/plan.js";
import { trashGroupPermissions } from "./access.js";
import { fencedTrashPlan, trashGroupFence, trashMemberFence } from "./lease.js";
import { firstEmptyMember, memberReceipt, memberResult } from "./results.js";

const windowSize = 20;

/** Materialize one indexed page and its checkpoint together. All previous items are terminal. */
export function emptyTrashWindowPlan(lease: TrashGroupLease, now: number): WritePlan<null> {
  const fence = trashGroupFence(lease, now);
  return fencedTrashPlan(
    {
      sql: `${fence.sql} and exists(select 1 from entry_trash_groups
        where id=? and action='empty' and sequence_cursor<sequence_ceiling)
        and not exists(select 1 from entry_trash_group_items where group_id=? and state='pending')`,
      params: [...fence.params, lease.groupId, lease.groupId],
    },
    (guard) => [
      {
        sql: `insert into entry_trash_group_items
          (group_id,entry_id,ordinal,model_key,title,revision,move_sequence)
          select g.id,e.id,e.trash_sequence,e.model_key,d.title,d.revision,e.trash_sequence
          from entry_trash_groups g
          join content_entries e on e.trash_sequence>g.sequence_cursor and e.trash_sequence<=g.sequence_ceiling
          join content_snapshots d on d.id=e.draft_snapshot_id
          where g.id=? and ${retainedEntrySql("e")} and ${guard.sql}
          order by e.trash_sequence limit ?`,
        params: [lease.groupId, ...guard.params, windowSize],
      },
      {
        checkpoint: "trash-group.window",
        sql: `update entry_trash_groups set sequence_cursor=case when (
          select count(*) from entry_trash_group_items where group_id=? and state='pending'
        )<? then sequence_ceiling else (
          select max(ordinal) from entry_trash_group_items where group_id=? and state='pending'
        ) end where id=? and ${guard.sql}`,
        params: [lease.groupId, windowSize, lease.groupId, lease.groupId, ...guard.params],
        expectedChanges: 1,
      },
      { ...firstEmptyMember(lease, now), slot: "member" },
    ],
  );
}

export function emptyTrashMemberPlan(
  lease: TrashGroupLease,
  { member }: Extract<TrashGroupTransition, { action: "empty" }>,
  now: number,
): WritePlan<"absent" | "denied" | null> {
  const { entryId, moveSequence } = member;
  const fence = trashMemberFence(lease, entryId, now, member);
  const authority = trashActorAuthority(lease.actorId, trashGroupPermissions("empty"));
  const admissionOutcome = {
    sql: `select case when not (${fence.sql}) or not exists(select 1 from entry_trash_group_items
      where group_id=? and entry_id=? and move_sequence=?) then 0
      when not exists(select 1 from content_entries e
        where e.id=? and e.trash_sequence=? and ${retainedEntrySql("e")}) then 2
      when not (${authority.sql}) then 3
      else 1 end`,
    params: [
      ...fence.params,
      lease.groupId,
      entryId,
      moveSequence,
      entryId,
      moveSequence,
      ...authority.params,
    ],
  };
  return {
    ...fencedTrashPlan(
      { sql: `(${admissionOutcome.sql})=1`, params: admissionOutcome.params },
      (guard) => [
        ...deleteRetainedEntry(entryId, guard),
        memberResult(lease, entryId, guard, "state='purged'"),
        memberReceipt(lease.groupId, entryId),
      ],
    ),
    admissionOutcome,
    diagnoseOutcome: (outcome) => (outcome === 2 ? "absent" : outcome === 3 ? "denied" : null),
  };
}
