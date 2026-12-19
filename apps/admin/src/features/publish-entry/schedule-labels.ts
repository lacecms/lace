export const scheduleReasons = {
  manual: "Cancelled by a publisher.",
  published: "Published immediately.",
  unpublished: "The entry was unpublished.",
  trashed: "The entry was moved to trash.",
  authority_lost: "The scheduler can no longer publish.",
  invalid_draft: "The saved draft failed validation.",
  route_conflict: "Another entry uses this path.",
  dependency_unavailable: "Required content or media is unavailable.",
  attempts_exhausted: "All processing attempts failed.",
};
export const scheduleLabels = {
  pending: "Scheduled",
  published: "Published",
  current: "Already current",
  cancelled: "Cancelled",
  failed: "Failed",
};
