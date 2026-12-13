import type {
  TrashGroupFailureReason,
  TrashGroupLease,
  TrashGroupMember,
} from "@lacecms/application";
import type { UnixMilliseconds } from "@lacecms/domain";
import {
  purgeReviewedTrashWritePlan,
  restoreTrashWritePlan,
  trashRestoreWarningsSql,
} from "../content/trash-write-plan.js";
import type { TrashModelResolver } from "../content/trash-repository.js";
import { retainedEntrySql, trashActorAuthority } from "../shared/entry-membership.js";
import type { WritePlan } from "../write-plan/plan.js";
import { trashGroupPermissions } from "./access.js";
import { trashMemberFence } from "./lease.js";
import { memberReceipt, memberResult } from "./results.js";

function retainedFailure(reason: string): TrashGroupFailureReason {
  switch (reason) {
    case "forbidden":
      return "AUTHORIZATION_DENIED";
    case "missing":
      return "ENTRY_MISSING";
    case "stale":
      return "CONTENT_REVISION_CONFLICT";
    default:
      return "CONTENT_INVALID_STATE";
  }
}

export function retainedTrashMemberPlan(
  lease: TrashGroupLease,
  member: TrashGroupMember,
  action: "restore" | "purge",
  now: UnixMilliseconds,
  resolveModel: TrashModelResolver,
): WritePlan<TrashGroupFailureReason | null> {
  const { entryId, modelKey } = member;
  const authority = trashActorAuthority(lease.actorId, trashGroupPermissions(action));
  const baseline = action === "restore" ? resolveModel(modelKey) : undefined;
  const inner =
    action === "restore"
      ? restoreTrashWritePlan(
          { ...member, restoredBy: { id: lease.actorId }, restoredAt: now },
          baseline && { key: modelKey, baseline },
          false,
        )
      : purgeReviewedTrashWritePlan(member, authority);
  const fence = trashMemberFence(lease, entryId, now, member);
  const classified = inner.admissionOutcome!;
  const admissionOutcome = {
    sql: `select case when not (${fence.sql}) then 0 else (
      with admission as materialized (select (${classified.sql}) as result)
      select case when result=1 and not exists(select 1 from content_entries e
        where e.id=? and e.model_key=? and ${retainedEntrySql("e")}) then -1 else result end
      from admission
    ) end`,
    params: [...fence.params, ...classified.params, entryId, modelKey],
  };
  return {
    admission: { sql: `(${admissionOutcome.sql})=1`, params: admissionOutcome.params },
    admissionOutcome,
    diagnoseOutcome: (result) =>
      result === 0
        ? null
        : result === -1
          ? "CONTENT_REVISION_CONFLICT"
          : retainedFailure(inner.diagnoseOutcome!(result)),
    diagnostics: {},
    diagnose() {
      throw new Error("Missing atomic retained Trash outcome.");
    },
    statements: (g) => [
      ...inner.statements(g),
      action === "restore"
        ? memberResult(
            lease,
            entryId,
            g,
            `state='restored',warnings_json=(
            select json_group_array(json_object('path',path,'targetId',targetId,'reason',reason))
            from (${trashRestoreWarningsSql("(select draft_snapshot_id from content_entries where id=?)")})
          )`,
            [entryId],
          )
        : memberResult(lease, entryId, g, "state='purged'"),
      memberReceipt(lease.groupId, entryId),
    ],
  };
}
