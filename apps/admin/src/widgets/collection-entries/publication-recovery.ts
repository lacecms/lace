import { publicationGroupRequestSchema, publicationGroupReceiptSchema } from "@lacecms/contracts";
import { useSyncExternalStore } from "react";
import * as v from "valibot";

const pending = v.strictObject({
  key: v.string(),
  request: publicationGroupRequestSchema,
  confirmedAt: v.number(),
});
const checkpoint = v.union([pending, publicationGroupReceiptSchema]);
export type PendingPublication = v.InferOutput<typeof pending>;
type Checkpoint = v.InferOutput<typeof checkpoint>;

export function publicationStorageKey(actor: string, model: string) {
  return "lace.publication." + JSON.stringify([actor, model]);
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("lace-publication", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("lace-publication", notify);
  };
}

export function usePublicationCheckpoint(key: string | undefined): Checkpoint | undefined {
  const raw = useSyncExternalStore(subscribe, () => {
    try {
      return key ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  });
  if (!raw) return;
  try {
    const parsed = v.safeParse(checkpoint, JSON.parse(raw));
    if (parsed.success) return parsed.output;
  } catch {
    /* Incomplete browser data cannot identify a reviewed submission. */
  }
}

export function rememberPublication(key: string, value?: Checkpoint) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    // The receipt is also retained in the collection URL.
  }
  window.dispatchEvent(new Event("lace-publication"));
}
