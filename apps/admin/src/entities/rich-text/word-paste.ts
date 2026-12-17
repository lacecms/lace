import type { PasteSource } from "./paste-source.js";

function listStyle(node: Element) {
  // CSSOM discards unknown Office properties.
  return /(?:^|;)\s*mso-list\s*:\s*([^;]+)/iu.exec(node.getAttribute("style") ?? "")?.[1]?.trim();
}

type ListKind = "ul" | "ol";

/** Some Word fragments supply list formatting separately from the paragraphs. */
function listFormats(root: DocumentFragment) {
  const formats = new Map<string, ListKind>();
  for (const style of root.querySelectorAll("style")) {
    for (const rule of style.textContent.matchAll(/@list\s+(l\d+:level[1-9])\s*\{([^{}]*)\}/giu)) {
      const format = /(?:^|;)\s*mso-level-number-format\s*:\s*([\w-]+)\s*(?:;|$)/iu
        .exec(rule[2]!)?.[1]
        ?.toLowerCase();
      if (format === "bullet") formats.set(rule[1]!.toLowerCase(), "ul");
      else if (format && /^(?:decimal|(?:alpha|roman)-(?:lower|upper))$/u.test(format))
        formats.set(rule[1]!.toLowerCase(), "ol");
    }
  }
  return formats;
}

function listInfo(p: Element, formats: ReadonlyMap<string, ListKind>) {
  const match = /^(l\d+)\s+level([1-9])\s+(lfo\d+)$/iu.exec(listStyle(p) ?? "");
  if (!match) return;
  const marker = [...p.querySelectorAll("span[style]")].find(
    (span) => listStyle(span)?.toLowerCase() === "ignore",
  );
  const declared = formats.get((match[1] + ":level" + match[2]).toLowerCase());
  const label = marker?.textContent.trim() ?? "";
  const marked = /^[•·●○▪◦■\uF0B7\uF0A7o–-]$/u.test(label)
    ? "ul"
    : /^(?:\d+(?:\.\d+)*|[a-z]|[ivxlcdm]+)[.)]$/iu.test(label)
      ? "ol"
      : undefined;
  if ((marker && !marked) || (declared && marked && declared !== marked)) return;
  const kind = marked ?? declared;
  if (!kind) return;
  return { marker, kind, level: Number(match[2]), identity: match[1] + "-" + match[3] };
}

function rebuildLists(parent: ParentNode, formats: ReadonlyMap<string, ListKind>) {
  const stack: HTMLElement[] = [];
  let identity: string | undefined;
  // Moving paragraphs into list items mutates the live childNodes collection.
  const children = Array.from(parent.childNodes);
  for (const child of children) {
    if (
      child.nodeType === Node.COMMENT_NODE ||
      (child.nodeType === Node.TEXT_NODE && !child.textContent?.trim())
    )
      continue;
    const p = child.nodeType === Node.ELEMENT_NODE ? (child as Element) : undefined;
    const info = p?.localName === "p" ? listInfo(p, formats) : undefined;
    if (!p || !info) {
      stack.length = 0;
      continue;
    }
    const { level, kind, marker } = info;
    if (identity !== info.identity) stack.length = 0;
    identity = info.identity;
    if (level > stack.length + 1) {
      stack.length = 0;
      continue;
    }
    stack.length = Math.min(stack.length, level);
    let list = stack[level - 1];
    if (list?.localName !== kind) {
      list = p.ownerDocument.createElement(kind);
      if (level === 1) p.before(list);
      else stack[level - 2]?.lastElementChild?.append(list);
      stack[level - 1] = list;
    }
    marker?.remove();
    const item = p.ownerDocument.createElement("li");
    list.append(item);
    item.append(p);
  }
}

export const wordPaste: PasteSource = {
  matches(root) {
    return [...root.querySelectorAll("meta[name=Generator i], [class], [style]")].some(
      (node) =>
        (node.localName === "meta" &&
          /^Microsoft Word\b/iu.test(node.getAttribute("content") ?? "")) ||
        [...node.classList].some((token) =>
          /^Mso(?:Normal|Heading[1-6]|ListParagraph\w*)$/iu.test(token),
        ) ||
        !!listStyle(node),
    );
  },
  prepare(root) {
    const formats = listFormats(root);
    const parents = new Set<ParentNode>();
    for (const p of root.querySelectorAll("p")) {
      const match = /(?:^|\s)MsoHeading([1-4])(?:\s|$)/iu.exec(p.className);
      if (match) {
        const heading = p.ownerDocument.createElement("h" + match[1]);
        heading.append(...p.childNodes);
        p.replaceWith(heading);
      } else if (p.parentNode && listStyle(p)) parents.add(p.parentNode);
    }
    for (const parent of parents) rebuildLists(parent, formats);
  },
};
