import { Editor } from "@tiptap/core";
import { expect, test, vi, afterEach } from "vitest";
import { richTextDocument, richTextExtensions } from "./rich-text-extensions.js";
import { docsSample, wordSample, tableSample, ordinarySample } from "./paste-samples.js";

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

function setup(content = "<p></p>") {
  const report = vi.fn();
  const update = vi.fn();
  const editor = new Editor({
    content,
    onUpdate: update,
    extensions: richTextExtensions({
      current: { focusToolbar: vi.fn(), openLink: vi.fn(), pasteNotice: report },
    }),
  });
  editors.push(editor);
  function paste({ html, text = "" }: { html: string; text?: string }) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        getData: (type: string) =>
          type === "text/html" ? html : type === "text/plain" ? text : "",
        files: [],
        types: ["text/plain", "text/html"],
      },
    });
    editor.view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }
  return { editor, paste, update, report, json: () => richTextDocument(editor.getJSON()) };
}

test.each([wordSample, docsSample, tableSample, ordinarySample])(
  "clipboard event %# gives one complete edit",
  (sample) => {
    const { paste, json, report, update } = setup();
    paste(sample);
    expect(json()).toEqual(sample.expected);
    expect(report).toHaveBeenLastCalledWith(sample.losses);
    expect(update).toHaveBeenCalledTimes(1);
  },
);

test("replaces a selection and isolates previous and following typing", () => {
  const { editor, paste, json } = setup("<p>Left middle right</p>");
  editor.commands.insertContent("!");
  editor.commands.setTextSelection({ from: 7, to: 13 });
  const before = json();
  paste({ html: '<p class="MsoNormal">first</p><p>last</p>' });
  expect(editor.getText({ blockSeparator: "|" })).toBe("!Left first|last right");
  const after = json();
  editor.commands.insertContent("?");
  editor.commands.undo();
  expect(json()).toEqual(after);
  editor.commands.undo();
  expect(json()).toEqual(before);
  editor.commands.redo();
  expect(json()).toEqual(after);
});

test("empty conversion preserves the range and history, or falls back to literal text", () => {
  const { editor, paste, report, update } = setup("<p>original</p>");
  editor.commands.setTextSelection({ from: 1, to: 9 });
  const before = editor.state;
  const html = '<p class="MsoNormal"><img src="x"></p>';
  paste({ html });
  expect(editor.state.doc.eq(before.doc)).toBe(true);
  expect(editor.state.selection.eq(before.selection)).toBe(true);
  expect(editor.can().undo()).toBe(false);
  expect(update).not.toHaveBeenCalled();
  expect(report).toHaveBeenLastCalledWith(["object", "rejected"]);
  paste({ html, text: "<b>Notes</b> **literal**" });
  expect(editor.getHTML()).toBe("<p>&lt;b&gt;Notes&lt;/b&gt; **literal**</p>");
  expect(report).toHaveBeenLastCalledWith(["object", "plain"]);
});

test("an invalid surrounding document prevents both replacements", () => {
  const { editor, paste, report, update } = setup(
    "<blockquote><h2>Invalid nesting</h2></blockquote><p>end</p>",
  );
  editor.commands.setTextSelection("Invalid nesting".length + 5);
  const before = editor.state;
  paste(docsSample);
  expect(editor.state.doc.eq(before.doc)).toBe(true);
  expect(report).toHaveBeenLastCalledWith(["rejected"]);
  expect(update).not.toHaveBeenCalled();
});

test("ordinary, plain and internal copies after cleanup use normal paste", () => {
  const { editor, paste, json } = setup();
  paste(wordSample);
  editor.commands.selectAll();
  paste({ html: '<p onclick="bad()">Hello <b>safe</b></p>' });
  expect(editor.getHTML()).toBe("<p>Hello <strong>safe</strong></p>");
  editor.commands.selectAll();
  paste({ html: "", text: "plain" });
  expect(editor.getText()).toBe("plain");
  editor.commands.selectAll();
  paste(docsSample);
  editor.commands.selectAll();
  const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
  paste({ html: dom.innerHTML });
  expect(json()).toEqual(docsSample.expected);
});

test("code and explicit plain-text paste avoid HTML processing", () => {
  const { editor, paste } = setup("<pre><code></code></pre>");
  paste({ html: docsSample.html, text: "  a\tb\nc" });
  expect(editor.getText()).toBe("  a\tb\nc");
  editor.commands.setContent("<p></p>");
  editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", shiftKey: true }));
  paste({ html: wordSample.html, text: "plain" });
  expect(editor.getHTML()).toBe("<p>plain</p>");
});
