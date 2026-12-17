import type { JSONContent } from "@tiptap/core";

/** Strip only editor-default absent attributes, never unsupported present values. */
export function richTextDocument(node: JSONContent): JSONContent {
  return {
    ...node,
    ...(node.content ? { content: node.content.map(richTextDocument) } : {}),
    ...(node.marks
      ? {
          marks: node.marks.map((mark) => {
            if (mark.type !== "link" || !mark.attrs) return mark;
            return {
              ...mark,
              attrs: Object.fromEntries(
                Object.entries(mark.attrs).filter(
                  ([key, value]) => !((key === "target" || key === "rel") && value == null),
                ),
              ),
            };
          }),
        }
      : {}),
  };
}
