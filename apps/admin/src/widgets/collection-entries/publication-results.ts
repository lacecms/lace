import type { PublicationGroupPageDto } from "@lacecms/contracts";
import type { AdminClient } from "../../shared/api/index.js";

export type PublicationItem = PublicationGroupPageDto["items"][number];
export const resultPageSize = 20;

// Fetch every bounded page so hidden failures remain selected even before the
// administrator expands the result list. Counts and receipt come from the first
// page; if it was still open, the next poll reconciles the whole group.
export async function loadPublicationResults(client: AdminClient, modelKey: string, group: string) {
  const first = await client.loadPublicationGroup(modelKey, group, undefined, resultPageSize);
  const items = [...first.items];
  let cursor = first.nextCursor;
  while (cursor !== undefined) {
    const page = await client.loadPublicationGroup(modelKey, group, cursor, resultPageSize);
    items.push(...page.items);
    cursor = page.nextCursor;
  }
  return { ...first, items };
}

const guidance: Readonly<Record<string, string>> = {
  ENTRY_MISSING: "This entry was deleted. Remove it from the selection.",
  COLLECTION_CHANGED: "This entry has moved. Review it in its current collection.",
  CONTENT_REVISION_CONFLICT: "The draft changed. Review its latest revision before publishing.",
  CONTENT_ROUTE_CONFLICT: "Another entry uses this route. Change the slug and save the draft.",
  AUTHORIZATION_DENIED: "Publication permission was lost. Ask an administrator to review access.",
  STORAGE_RETRY_EXHAUSTED: "Storage was unavailable. Review the saved draft and retry.",
};
export function publicationIssue(row: PublicationItem) {
  return (
    guidance[row.reason ?? ""] ??
    `Review the draft and correct ${(row.reason ?? "validation failed").replaceAll("_", " ").toLowerCase()}.`
  );
}
export function resultLabel(row: PublicationItem) {
  return row.label === row.entryId && row.reason === "ENTRY_MISSING"
    ? `Missing entry ${row.ordinal + 1}`
    : row.label;
}
