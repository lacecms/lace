/** Adapters can interpret the inert input. Only the common converter builds output. */
export interface PasteSource {
  matches(root: DocumentFragment): boolean;
  prepare(root: DocumentFragment): void;
}

export type PasteLoss = "table" | "object";
export type PasteNotice = PasteLoss | "plain" | "rejected";
export type PasteResult =
  | { kind: "fragment"; fragment: DocumentFragment; losses: PasteLoss[] }
  | { kind: "fallback"; losses: PasteLoss[] };
