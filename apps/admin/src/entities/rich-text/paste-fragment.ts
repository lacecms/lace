import { isSafeUrl } from "@lacecms/content";
import type { PasteLoss, PasteResult } from "./paste-source.js";

const ignored = new Set([
  "script",
  "style",
  "meta",
  "title",
  "link",
  "base",
  "template",
  "noscript",
  "head",
  "xml",
  "o:p",
  "w:worddocument",
]);
const objects = new Set([
  "img",
  "object",
  "iframe",
  "embed",
  "video",
  "audio",
  "svg",
  "canvas",
  "math",
  "v:shape",
  "v:imagedata",
]);
const blocks = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "hr",
  "br",
  "div",
]);
const maxDepth = 100;

interface Marks {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: Element;
}

function readMarks(element: HTMLElement, parent: Marks): Marks {
  const { localName: tag, style } = element;
  const marks = { ...parent };
  if (tag === "b" || tag === "strong") marks.bold = true;
  if (tag === "i" || tag === "em") marks.italic = true;
  if (["s", "del", "strike"].includes(tag)) marks.strike = true;
  if (tag === "code") marks.code = true;
  if (tag === "a") marks.link = element;
  const weight = style.fontWeight;
  if (weight) marks.bold = weight === "bold" || weight === "bolder" || Number(weight) >= 600;
  if (style.fontStyle) marks.italic = /^(italic|oblique)/u.test(style.fontStyle);
  const decoration = style.textDecorationLine || style.textDecoration;
  if (decoration) marks.strike = decoration.includes("line-through");
  return marks;
}

function markedText(document: Document, text: string, marks: Marks): Node {
  let node: Node = document.createTextNode(text);
  function wrap(tag: string) {
    const element = document.createElement(tag);
    element.append(node);
    node = element;
    return element;
  }
  if (marks.code) return wrap("code");
  if (marks.bold) wrap("strong");
  if (marks.italic) wrap("em");
  if (marks.strike) wrap("s");
  const href = marks.link?.getAttribute("href");
  if (marks.link && isSafeUrl(href)) {
    const link = wrap("a");
    link.setAttribute("href", href);
    if (marks.link.getAttribute("target") === "_blank") link.setAttribute("target", "_blank");
    if (marks.link.getAttribute("rel")?.split(/\s+/u).includes("nofollow"))
      link.setAttribute("rel", "nofollow");
  }
  return node;
}

type Container = DocumentFragment | HTMLElement;

/** Rebuild semantic nodes in the template's inert document. No source DOM is adopted. */
export function convertPaste(root: DocumentFragment): PasteResult {
  const document = root.ownerDocument;
  const fragment = document.createDocumentFragment();
  const losses = new Set<PasteLoss>();

  function visit(source: Node, target: Container, marks: Marks, depth: number, inPre = false) {
    if (depth > maxDepth) throw new RangeError("Clipboard nesting limit");
    if (source.nodeType === Node.TEXT_NODE) {
      const text = source.nodeValue ?? "";
      target.append(inPre ? document.createTextNode(text) : markedText(document, text, marks));
      return;
    }
    if (source.nodeType !== Node.ELEMENT_NODE) return;
    const element = source as HTMLElement;
    const tag = element.localName;
    if (ignored.has(tag) || element.hidden || element.style?.display === "none") return;
    if (objects.has(tag) || element.namespaceURI !== "http://www.w3.org/1999/xhtml") {
      losses.add("object");
      return;
    }
    if (tag === "table") losses.add("table");
    if (inPre && tag === "br") {
      target.append("\n");
      return;
    }
    const nextMarks = readMarks(element, marks);
    if (!inPre && tag === "tr") {
      const row = document.createElement("p");
      for (const cell of element.children) {
        const content = document.createDocumentFragment();
        visit(cell, content, nextMarks, depth + 1);
        for (const br of content.querySelectorAll("br")) br.replaceWith("\n");
        for (const block of content.querySelectorAll("p,div,li,h1,h2,h3,h4,pre,blockquote"))
          block.append("\n");
        const text = content.textContent.trim();
        if (!text) continue;
        if (row.hasChildNodes()) row.append(document.createElement("br"));
        for (const [i, line] of text.split(/\r?\n/u).entries()) {
          if (i) row.append(document.createElement("br"));
          row.append(line);
        }
      }
      if (row.hasChildNodes()) target.append(row);
      return;
    }
    let container = target;
    if (!inPre && (blocks.has(tag) || tag === "h5" || tag === "h6")) {
      const nested =
        target.nodeType === Node.ELEMENT_NODE && (target as HTMLElement).closest("li,blockquote");
      const flatten =
        tag === "h5" || tag === "h6" || (nested && (/^h[1-4]$/u.test(tag) || tag === "blockquote"));
      container = document.createElement(flatten ? (tag === "blockquote" ? "div" : "p") : tag);
      target.append(container);
    }
    for (const child of source.childNodes)
      visit(child, container, nextMarks, depth + 1, inPre || tag === "pre");
  }

  for (const child of root.childNodes) visit(child, fragment, {}, 0);
  if (!fragment.textContent.trim() && !fragment.querySelector("hr,pre"))
    return { kind: "fallback", losses: [...losses] };
  return { kind: "fragment", fragment, losses: [...losses] };
}
