import type {
  TrashGroupItem,
  TrashGroupLease,
  TrashGroupPage,
  TrashGroupAction,
  TrashGroupFailureReason,
} from "@lacecms/application";
import { contentEntryId, contentModelKey, unixMilliseconds } from "@lacecms/domain";
import { encodeCursor, operationalPage } from "../shared/cursors.js";
import { firstPendingTrashMember, trashGroupFence } from "./lease.js";

export interface TrashItemRow {
  readonly entry_id: string;
  readonly model_key: string;
  readonly title: string;
  readonly ordinal: number;
  readonly revision: number;
  readonly state: TrashGroupItem["status"];
  readonly reason: TrashGroupFailureReason | null;
  readonly warnings_json: string | null;
  readonly removed_public_version: number | null;
}

export function trashMemberIdentity(row: TrashItemRow) {
  return {
    entryId: contentEntryId(row.entry_id),
    modelKey: contentModelKey(row.model_key),
    title: row.title,
    ordinal: row.ordinal,
    expectedRevision: row.revision,
  };
}

export function trashGroupItem(row: TrashItemRow): TrashGroupItem {
  const member = trashMemberIdentity(row);
  switch (row.state) {
    case "moved":
      return { ...member, status: row.state, removedPublicVersion: row.removed_public_version };
    case "restored":
      return { ...member, status: row.state, warnings: JSON.parse(row.warnings_json ?? "[]") };
    case "failed":
      return { ...member, status: row.state, reason: row.reason! };
    default:
      return { ...member, status: row.state };
  }
}

export const trashItemColumns =
  "entry_id,model_key,title,ordinal,revision,state,reason,warnings_json,removed_public_version";

export type EmptyTrashItemRow = TrashItemRow & { readonly move_sequence: number };

export function firstEmptyMember(lease: TrashGroupLease, now: number) {
  const fence = trashGroupFence(lease, now);
  return {
    sql: `select ${trashItemColumns},move_sequence from entry_trash_group_items
      where group_id=? and entry_id=(${firstPendingTrashMember}) and ${fence.sql}`,
    params: [lease.groupId, lease.groupId, ...fence.params],
  };
}

interface GroupStatusRow {
  readonly id: string;
  readonly action: TrashGroupAction;
  readonly total: number;
  readonly closed_at: number | null;
  readonly receipt_json: string | null;
  readonly scan_complete: number | null;
}

export function trashGroupPage(
  group: GroupStatusRow,
  counts: readonly { state: TrashGroupItem["status"]; n: number }[],
  items: readonly TrashItemRow[],
  cursorKind: string,
  limit: number,
): TrashGroupPage {
  const totals = { pending: 0, moved: 0, restored: 0, purged: 0, skipped: 0, failed: 0 };
  for (const { state, n } of counts) totals[state] = n;
  if (group.action === "empty") {
    // Entries that left before their window was read have no item identity to report.
    const unseen = group.total - counts.reduce((total, { n }) => total + n, 0);
    totals[group.scan_complete === 1 ? "skipped" : "pending"] += unseen;
  }
  return {
    ...operationalPage(
      items,
      limit,
      (row) => encodeCursor(cursorKind, row.ordinal, row.entry_id),
      trashGroupItem,
    ),
    groupId: group.id,
    action: group.action,
    total: group.total,
    counts: totals,
    closedAt: group.closed_at === null ? null : unixMilliseconds(group.closed_at),
    build: group.receipt_json === null ? null : JSON.parse(group.receipt_json),
  };
}

/** Place the result in the same write plan as the content transition. */
export function memberResult(
  lease: Pick<import("@lacecms/application").TrashGroupLease, "groupId">,
  entryId: string,
  guard: import("../write-plan/plan.js").WritePlanGuard,
  write: string,
  params: readonly unknown[] = [],
): import("../write-plan/plan.js").WritePlanStatement {
  return {
    checkpoint: "trash-group.result",
    sql: `update entry_trash_group_items set ${write}
      where group_id=? and entry_id=? and state='pending' and ${guard.sql}`,
    params: [...params, lease.groupId, entryId, ...guard.params],
    expectedChanges: 1,
  };
}

export function memberReceipt(groupId: string, entryId: string) {
  return {
    slot: "member",
    sql: `select ${trashItemColumns} from entry_trash_group_items where group_id=? and entry_id=?`,
    params: [groupId, entryId],
  };
}
