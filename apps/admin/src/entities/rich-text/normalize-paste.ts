import type { PasteResult, PasteSource } from "./paste-source.js";
import { convertPaste } from "./paste-fragment.js";
import { wordPaste } from "./word-paste.js";
import { docsPaste } from "./docs-paste.js";

const sources: readonly PasteSource[] = [wordPaste, docsPaste];

/** Undefined delegates to the existing editor clipboard parser. */
export function normalizePaste(
  html: string,
  document: Document,
  adapters = sources,
): PasteResult | undefined {
  const template = document.createElement("template");
  try {
    template.innerHTML = html;
    const root = template.content;
    if (root.querySelector("[data-pm-slice]")) return;
    const matches = adapters.filter((source) => source.matches(root));
    if (!matches.length) return;
    if (matches.length === 1) matches[0]?.prepare(root);
    return convertPaste(root);
  } catch {
    // Never hand failed source conversion back to the HTML parser.
    return { kind: "fallback", losses: [] };
  }
}
