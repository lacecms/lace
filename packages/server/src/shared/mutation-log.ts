import type { ContentMutation, ContentMutationObserver } from "@lacecms/application";
import type { Context } from "hono";

export function contentMutationObserver(context: Context): ContentMutationObserver {
  return (mutation) => context.set("lace.contentMutation", mutation);
}

export function contentMutationLogFields(mutation: ContentMutation | undefined) {
  if (mutation === undefined) return {};
  const { operation, entryId, modelKey, mutationOutcome, eventId, targetVersion } = mutation;
  return {
    operation,
    entryId,
    modelKey,
    mutationOutcome,
    ...(eventId !== undefined && targetVersion !== undefined ? { eventId, targetVersion } : {}),
  };
}
