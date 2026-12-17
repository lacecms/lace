import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { DOMParser, Fragment, Slice } from "@tiptap/pm/model";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import { validateRichTextDocument } from "@lacecms/content";
import { normalizePaste } from "./normalize-paste.js";
import type { PasteNotice, PasteResult } from "./paste-source.js";
import { richTextDocument } from "./rich-text-document.js";

function replacement(state: EditorState, input: DocumentFragment | string) {
  try {
    const { schema, selection } = state;
    const content =
      typeof input === "string"
        ? Fragment.fromArray(
            input
              .split(/\r\n?|\n/u)
              .map((line) =>
                schema.nodes.paragraph!.create(null, line ? schema.text(line) : undefined),
              ),
          )
        : DOMParser.fromSchema(schema).parse(input, { context: selection.$from }).content;
    // Open only edge paragraphs so text joins at the caret without lifting
    // the first item out of a list or losing the first heading.
    const slice = new Slice(
      content,
      content.firstChild?.type === schema.nodes.paragraph ? 1 : 0,
      content.lastChild?.type === schema.nodes.paragraph ? 1 : 0,
    );
    const tr = state.tr.replaceSelection(slice);
    if (!tr.docChanged) return;
    tr.doc.check();
    validateRichTextDocument(richTextDocument(tr.doc.toJSON()));
    return tr;
  } catch {
    // Invalid structure or selection fit. Never dispatch a partial replacement.
    return undefined;
  }
}

export function documentPaste(report: (notices: PasteNotice[]) => void) {
  return Extension.create({
    name: "laceDocumentPaste",
    priority: 1000,
    addProseMirrorPlugins() {
      // Only a synchronous clipboard event may claim its HTML transform.
      // Plain text, code and drag/drop share some of these hooks.
      let pending: { event: ClipboardEvent; result?: PasteResult } | undefined;
      return [
        new Plugin({
          props: {
            handleDOMEvents: {
              paste(view, event) {
                if (!view.editable) return false;
                pending = { event };
                queueMicrotask(() => {
                  if (pending?.event === event) pending = undefined;
                });
                return false;
              },
            },
            transformPastedHTML(html, view) {
              if (!pending || !view.editable) return html;
              const result = normalizePaste(html, view.dom.ownerDocument);
              if (!result) return html;
              pending.result = result;
              return "";
            },
            handlePaste(view, event) {
              const result = pending?.event === event ? pending.result : undefined;
              pending = undefined;
              if (!view.editable) return false;
              if (!result) {
                report([]);
                return false;
              }
              const notices: PasteNotice[] = [...result.losses];
              const { state } = view;
              let tr = result.kind === "fragment" ? replacement(state, result.fragment) : undefined;
              if (!tr) {
                const plain = event.clipboardData?.getData("text/plain");
                if (plain?.trim()) tr = replacement(state, plain);
                notices.push(tr ? "plain" : "rejected");
              }
              if (tr) {
                // No uiEvent=paste: secondary Markdown paste rules would rewrite
                // already validated text. Keep adjacent typing in separate groups.
                view.dispatch(closeHistory(tr).scrollIntoView());
                view.dispatch(closeHistory(view.state.tr));
              }
              report(notices);
              return true;
            },
          },
        }),
      ];
    },
  });
}
