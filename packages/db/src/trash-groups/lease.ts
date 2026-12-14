import type { TrashGroupLease, TrashGroupMember } from "@lacecms/application";
import type { WritePlan, WritePlanSql } from "../write-plan/plan.js";

export const trashGroupLeaseMs = 60_000;

export function trashGroupFence(lease: TrashGroupLease, now: number): WritePlanSql {
  return {
    sql: `exists(select 1 from entry_trash_groups where id=? and actor_id=? and action=?
      and generation=? and generation>0 and closed_at is null and due_at=? and due_at>?)`,
    params: [lease.groupId, lease.actorId, lease.action, lease.generation, lease.expiresAt, now],
  };
}

export const firstPendingTrashMember = `select entry_id from entry_trash_group_items
  where group_id=? and state='pending' order by ordinal limit 1`;

export function trashMemberFence(
  lease: TrashGroupLease,
  entryId: string,
  now: number,
  member?: TrashGroupMember,
): WritePlanSql {
  const group = trashGroupFence(lease, now);
  return {
    sql: `(${group.sql}) and ?=(${firstPendingTrashMember})${
      member === undefined
        ? ""
        : ` and exists(select 1 from entry_trash_group_items where group_id=? and entry_id=?
          and ordinal=? and revision=? and model_key=?)`
    }`,
    params: [
      ...group.params,
      entryId,
      lease.groupId,
      ...(member === undefined
        ? []
        : [lease.groupId, entryId, member.ordinal, member.expectedRevision, member.modelKey]),
    ],
  };
}

export function fencedTrashPlan(
  admission: WritePlanSql,
  statements: WritePlan<null>["statements"],
): WritePlan<null> {
  return { admission, diagnostics: {}, diagnose: () => null, statements };
}
