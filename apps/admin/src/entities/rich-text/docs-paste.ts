import type { PasteSource } from "./paste-source.js";

const wrapper = '[id^="docs-internal-guid-"]';

export const docsPaste: PasteSource = {
  matches: (root) => !!root.querySelector(wrapper),
  prepare(root) {
    // Docs sometimes uses a <b> around the entire fragment.
    for (const node of root.querySelectorAll<HTMLElement>(wrapper)) {
      if (
        node.localName === "b" &&
        (!node.style.fontWeight || ["normal", "400"].includes(node.style.fontWeight))
      ) {
        node.replaceWith(...node.childNodes);
      }
    }
    for (const list of root.querySelectorAll("ol,ul")) {
      const parent = list.parentElement;
      const previous = list.previousElementSibling;
      if (
        (parent?.localName === "ol" || parent?.localName === "ul") &&
        previous?.localName === "li"
      ) {
        let between = previous.nextSibling;
        while (between && between !== list && !between.textContent?.trim())
          between = between.nextSibling;
        if (between === list) previous.append(list);
      }
    }
  },
};
