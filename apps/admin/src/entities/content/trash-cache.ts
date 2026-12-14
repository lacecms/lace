import type { QueryClient } from "@tanstack/react-query";
import { adminQueryKeys } from "../../shared/api/index.js";

/** A move or restore changes both the list and the availability of references to this ID. */
export function refreshTrashState(cache: QueryClient, modelKey?: string, entryId?: string) {
  // The moving editor stays mounted until the dialog releases focus. Avoid a 404
  // refetch while it leaves, and never reopen a cached copy of the old draft.
  cache.removeQueries({
    queryKey: entryId ? adminQueryKeys.entry(entryId) : ["admin", "entry"],
    type: "inactive",
  });
  for (const queryKey of [
    modelKey ? adminQueryKeys.modelEntries(modelKey) : ["admin", "entries"],
    adminQueryKeys.models,
    adminQueryKeys.trash,
    adminQueryKeys.references,
    adminQueryKeys.media,
    entryId ? adminQueryKeys.previewStatus(entryId) : ["admin", "preview", "status"],
    adminQueryKeys.builds,
    ["admin", "link-statuses"],
    ["admin", "link-targets"],
    ["admin", "link-impact"],
    ["admin", "reference-impact"],
    ["admin", "incoming-locations"],
  ]) {
    void cache.invalidateQueries({ queryKey });
  }
}
