import { sha256CanonicalJson } from "@lacecms/content";
import type { AdmitPublicationGroup } from "../ports/publication-groups.js";

/** Initial admission ceiling. Both runtimes bind the whole selection as one JSON value. */
export const MAX_PUBLICATION_SELECTION = 100;

export async function preparePublicationGroupAdmission(input: AdmitPublicationGroup) {
  const { selection, modelKey, requestKey } = input;
  if (
    !/^[!-~]{1,255}$/u.test(requestKey) ||
    !modelKey ||
    selection.length === 0 ||
    selection.length > MAX_PUBLICATION_SELECTION
  )
    return null;
  const ids = new Set<string>();
  const pairs = [];
  for (const { entryId, revision } of selection) {
    if (
      !entryId ||
      entryId.length > 255 ||
      ids.has(entryId) ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      return null;
    ids.add(entryId);
    pairs.push({ entryId, revision });
  }
  const reviewed = { ...input, selection: pairs };
  const ordered = pairs.toSorted((a, b) => (a.entryId < b.entryId ? -1 : 1));
  return { reviewed, digest: await sha256CanonicalJson({ modelKey, selection: ordered }) };
}
