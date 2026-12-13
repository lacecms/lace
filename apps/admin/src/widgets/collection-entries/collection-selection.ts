import type { ContentEntrySummaryDto } from "@lacecms/contracts";
import { useState } from "react";
import type { PublicationItem } from "./publication-results.js";

export interface CollectionSelectionControls {
  readonly ids: ReadonlySet<string>;
  readonly eligible: ReadonlySet<string>;
  readonly disabled: boolean;
  issue(id: string): string | undefined;
  toggle(ids: readonly string[], checked: boolean): void;
}

/** Publication retries can include off-screen outcomes. Moving always requires
 * the complete selection to be present in the current, eligible rows. */
export function useCollectionSelection(
  items: readonly ContentEntrySummaryDto[],
  canPublish: boolean,
  outcomes: ReadonlyMap<string, PublicationItem>,
  queryIdentity: string,
) {
  const [changes, setChanges] = useState(new Map<string, boolean>());
  const [previousQuery, setPreviousQuery] = useState(queryIdentity);
  const queryChanged = previousQuery !== queryIdentity;
  if (queryChanged) {
    setPreviousQuery(queryIdentity);
    setChanges(new Map());
  }

  const eligible = new Set(
    items.filter((row) => canPublish || row.status === "draft").map((row) => row.id),
  );
  const ids = new Set<string>();
  for (const row of outcomes.values()) {
    if (row.state === "failed" || row.state === "pending") ids.add(row.entryId);
  }
  for (const [id, checked] of changes) {
    if (checked && (outcomes.has(id) || eligible.has(id))) ids.add(id);
    else ids.delete(id);
  }

  function toggle(changed: readonly string[], checked: boolean) {
    setChanges((previous) => {
      const next = new Map(previous);
      for (const id of changed) next.set(id, checked);
      return next;
    });
  }
  return { ids, eligible, toggle, queryChanged, reset: () => setChanges(new Map()) };
}
