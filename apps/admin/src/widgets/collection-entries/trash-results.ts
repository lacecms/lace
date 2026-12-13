import type { TrashGroupPageDto } from "@lacecms/contracts";

export type Outcome = TrashGroupPageDto["items"][number];
const reasons = {
  AUTHORIZATION_DENIED: "You no longer have permission for this action.",
  CONTENT_INVALID_STATE: "Check the collection configuration and entry state.",
  CONTENT_LINKS_IN_USE: "Review published links before moving this entry.",
  CONTENT_LINK_IMPACT_CHANGED: "Incoming links changed. Review them again.",
  CONTENT_REFERENCE_IMPACT_CHANGED: "References changed. Review them again.",
  CONTENT_REFERENCES_IN_USE: "Remove published references to this entry first.",
  CONTENT_REFERENCE_REVIEW_REQUIRED: "Review referring drafts before moving this entry.",
  CONTENT_REVISION_CONFLICT: "The revision changed. Review the current entry.",
  ENTRY_MISSING: "This entry is no longer available.",
  RETRY_EXHAUSTED: "Processing stopped after repeated attempts. Try again.",
} satisfies Record<Extract<Outcome, { status: "failed" }>["reason"], string>;

export function outcomeLabel(item: Outcome) {
  switch (item.status) {
    case "pending":
      return "Pending";
    case "failed":
      return "Failed · " + reasons[item.reason];
    case "moved":
      return "Moved to trash";
    case "purged":
      return "Permanently deleted";
    case "skipped":
      return "Skipped · Entry changed or left Trash.";
    case "restored":
      return item.warnings.length
        ? "Restored as draft · Unavailable references at " +
            item.warnings.map((w) => w.path).join(", ")
        : "Restored as draft";
  }
}

export function progress(data: TrashGroupPageDto) {
  const { action, counts, completed, total } = data;
  if (!data.closedAt) {
    const verb = {
      move: "Moving to trash",
      restore: "Restoring drafts",
      purge: "Deleting permanently",
      empty: "Emptying trash",
    }[action];
    return `${verb} · ${completed} of ${total} processed`;
  }
  const done =
    action === "move"
      ? `${counts.moved} moved to trash`
      : action === "restore"
        ? `${counts.restored} restored as drafts`
        : `${counts.purged} permanently deleted`;
  return (
    `${done} · ${counts.failed} failed` + (counts.skipped ? ` · ${counts.skipped} skipped` : "")
  );
}
