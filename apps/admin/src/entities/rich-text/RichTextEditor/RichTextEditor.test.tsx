import { LINK_URL_MESSAGE } from "../../content/index.js";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { validateRichTextDocument } from "@lacecms/content";
import { expect, test, vi } from "vitest";
import { RichTextEditor } from "./index.js";

const paragraph = {
  content: [{ content: [{ text: "Hello", type: "text" }], type: "paragraph" }],
  type: "doc",
};

test("renders a labelled textbox with its field id, description, and toolbar", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const { rerender } = render(
    <RichTextEditor
      linkUrlMessage={LINK_URL_MESSAGE}
      describedBy="body-help"
      id="field-body"
      label="Body"
      onBlur={() => undefined}
      onChange={change}
      value={paragraph}
    />,
  );

  expect(await screen.findByRole("toolbar", { name: "Body formatting" })).toBeInTheDocument();
  const textbox = screen.getByRole("textbox", { name: "Body" });
  expect(textbox).toHaveAttribute("id", "field-body");
  expect(textbox).toHaveAttribute("aria-describedby", "body-help");
  expect(textbox).toHaveAttribute("aria-multiline", "true");
  expect(textbox).not.toHaveAttribute("aria-invalid");
  expect(textbox).toHaveTextContent("Hello");

  rerender(
    <RichTextEditor
      linkUrlMessage={LINK_URL_MESSAGE}
      describedBy="body-help body-error"
      id="field-body"
      invalid
      label="Body"
      onBlur={() => undefined}
      onChange={change}
      value={paragraph}
    />,
  );
  await waitFor(() => expect(textbox).toHaveAttribute("aria-invalid", "true"));
  expect(textbox).toHaveAttribute("aria-describedby", "body-help body-error");

  await user.click(screen.getByRole("button", { name: "Numbered list" }));
  await waitFor(() =>
    expect(change).toHaveBeenLastCalledWith(
      expect.objectContaining({ content: [expect.objectContaining({ type: "orderedList" })] }),
    ),
  );
  expect(() => validateRichTextDocument(change.mock.lastCall?.[0])).not.toThrow();
});

test("an empty editor shows an accessible placeholder", async () => {
  render(
    <RichTextEditor
      linkUrlMessage={LINK_URL_MESSAGE}
      id="field-body"
      label="Body"
      onBlur={() => undefined}
      onChange={() => undefined}
      value={undefined}
    />,
  );
  const textbox = await screen.findByRole("textbox", { name: "Body" });
  expect(textbox).toHaveAttribute("aria-placeholder", "Write something…");
  await waitFor(() =>
    expect(textbox.querySelector("p")).toHaveAttribute("data-placeholder", "Write something…"),
  );
});

test("a read-only editor has no toolbar and no placeholder", async () => {
  render(
    <RichTextEditor
      linkUrlMessage={LINK_URL_MESSAGE}
      id="field-body"
      label="Body"
      onBlur={() => undefined}
      onChange={() => undefined}
      readOnly
      value={undefined}
    />,
  );
  const textbox = await screen.findByRole("textbox", { name: "Body" });
  expect(textbox).toHaveAttribute("contenteditable", "false");
  expect(textbox).not.toHaveAttribute("aria-placeholder");
  expect(textbox.querySelector("[data-placeholder]")).toBe(null);
  expect(screen.queryByRole("toolbar")).toBe(null);
});

test("keyboard shortcuts open the link control and focus the toolbar", async () => {
  render(
    <RichTextEditor
      linkUrlMessage={LINK_URL_MESSAGE}
      id="field-body"
      label="Body"
      onBlur={() => undefined}
      onChange={() => undefined}
      value={paragraph}
    />,
  );
  const textbox = await screen.findByRole("textbox", { name: "Body" });
  fireEvent.keyDown(textbox, { altKey: true, key: "F10" });
  expect(screen.getByRole("combobox", { name: "Text style" })).toHaveFocus();

  fireEvent.keyDown(textbox, { ctrlKey: true, key: "k" });
  expect(await screen.findByLabelText("Link URL")).toHaveFocus();
});

test("changing a prompt updates decoration and aria without content edits or history loss", async () => {
  const change = vi.fn();
  const props = {
    id: "field-body",
    label: "Body",
    onBlur: () => undefined,
    onChange: change,
    value: undefined,
  };
  const { rerender } = render(
    <RichTextEditor linkUrlMessage={LINK_URL_MESSAGE} {...props} placeholder="First" />,
  );
  const textbox = await screen.findByRole("textbox", { name: "Body" });
  expect(textbox).toHaveAttribute("aria-placeholder", "First");
  expect(textbox.querySelector("p")).toHaveAttribute("data-placeholder", "First");
  rerender(<RichTextEditor linkUrlMessage={LINK_URL_MESSAGE} {...props} placeholder="Next" />);
  await waitFor(() =>
    expect(textbox.querySelector("p")).toHaveAttribute("data-placeholder", "Next"),
  );
  expect(change).not.toHaveBeenCalled();
  const editor = (textbox as HTMLElement & { editor: import("@tiptap/core").Editor }).editor;
  editor.commands.insertContent("Typed");
  editor.commands.setTextSelection(3);
  const calls = change.mock.calls.length;
  rerender(<RichTextEditor linkUrlMessage={LINK_URL_MESSAGE} {...props} placeholder="" />);
  await waitFor(() => expect(textbox).toHaveAttribute("aria-placeholder", ""));
  expect(screen.getByRole("textbox", { name: "Body" })).toBe(textbox);
  expect(editor.state.selection.from).toBe(3);
  expect(change).toHaveBeenCalledTimes(calls);
  expect(editor.getText()).toBe("Typed");
  expect(editor.commands.undo()).toBe(true);
  expect(editor.getText()).toBe("");
  rerender(
    <RichTextEditor linkUrlMessage={LINK_URL_MESSAGE} {...props} placeholder="Hidden" readOnly />,
  );
  await waitFor(() => expect(textbox).not.toHaveAttribute("aria-placeholder"));
  expect(textbox.querySelector("[data-placeholder]")).toBeNull();
});

test("paste notices belong to one field and leave focus and errors intact", async () => {
  const change = vi.fn();
  const props = {
    value: undefined,
    onBlur: vi.fn(),
    linkUrlMessage: LINK_URL_MESSAGE,
    onChange: change,
  };
  render(
    <>
      <RichTextEditor {...props} id="first" invalid describedBy="error" label="First" />
      <RichTextEditor {...props} id="second" label="Second" />
      <RichTextEditor {...props} id="locked" label="Locked" readOnly />
    </>,
  );
  const first = await screen.findByRole("textbox", { name: "First" });
  const status = screen.getByRole("status", { name: "First paste" });
  const mixed = '<p class="MsoNormal">Before<img src="x"></p><table><tr><td>Cell</td></tr></table>';
  function paste(box: HTMLElement, html: string, text = "") {
    fireEvent.paste(box, {
      clipboardData: {
        getData: (type: string) => (type === "text/html" ? html : text),
        files: [],
        types: ["text/html", "text/plain"],
      },
    });
  }
  first.focus();
  paste(first, mixed);
  expect(status).toHaveTextContent(
    "Images or embedded objects were skipped. Tables were converted to text.",
  );
  expect(first).toHaveFocus();
  expect(first).toHaveAttribute("aria-invalid", "true");
  expect(first).toHaveAttribute("aria-describedby", "error");
  expect(screen.getByRole("status", { name: "Second paste" })).toBeEmptyDOMElement();
  paste(screen.getByRole("textbox", { name: "Locked" }), mixed);
  expect(screen.queryByRole("status", { name: "Locked paste" })).toBeNull();
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(first, { key: "Enter", keyCode: 13 });
  expect(status).toBeEmptyDOMElement();
  paste(first, '<p class="MsoNormal"><img src=x></p>');
  expect(status).toHaveTextContent("Nothing could be pasted.");
  paste(first, '<p class="MsoNormal"></p>', "Notes");
  expect(status).toHaveTextContent("Pasted as plain text.");
  paste(first, '<p class="MsoNormal" style="color:red">Clean</p>');
  expect(status).toBeEmptyDOMElement();
});
