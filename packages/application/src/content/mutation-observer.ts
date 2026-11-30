import type { ContentEntry } from "@lacecms/domain";

export interface ContentMutation {
  readonly operation:
    | "create"
    | "save"
    | "duplicate"
    | "revert"
    | "publish"
    | "unpublish"
    | "delete";
  readonly entryId: ContentEntry["id"];
  readonly modelKey: ContentEntry["model"]["key"];
  readonly mutationOutcome: "committed" | "replayed";
  readonly eventId?: string;
  readonly targetVersion?: number;
}

export type ContentMutationObserver = (mutation: ContentMutation) => void;

export function observeContentMutation(
  observer: ContentMutationObserver | undefined,
  operation: ContentMutation["operation"],
  entry: ContentEntry,
  result?: {
    readonly outcome?: string;
    readonly eventId?: string;
    readonly targetVersion?: number;
  },
): void {
  const mutationOutcome = result?.outcome === "replayed" ? "replayed" : "committed";
  const build =
    mutationOutcome === "committed" &&
    result?.eventId !== undefined &&
    result.targetVersion !== undefined
      ? { eventId: result.eventId, targetVersion: result.targetVersion }
      : {};
  try {
    observer?.({
      operation,
      entryId: entry.id,
      modelKey: entry.model.key,
      mutationOutcome,
      ...build,
    });
  } catch {
    // A diagnostic observer cannot change the result of an acknowledged write.
  }
}
