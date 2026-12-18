import { expect, test } from "vitest";
import { normalizePaste } from "./normalize-paste.js";
import { wordSample } from "./paste-samples.js";

function word(html: string) {
  const result = normalizePaste(html, document);
  if (result?.kind !== "fragment") throw new Error("Missing Word fragment");
  expect(result.losses).toEqual(wordSample.losses);
  return result.fragment;
}
test("Word numbered and bullet runs form nested lists without repeated markers", () => {
  const root = word(wordSample.html);
  expect([...root.children].map((node) => node.outerHTML)).toEqual([
    "<h2>Notes</h2>",
    "<ol><li><p>First</p><ul><li><p>Child</p></li></ul></li><li><p>Second</p></li></ol>",
    "<p>После</p>",
  ]);
});
test("changes of identity, kind and prose break list groups", () => {
  const line = (n: number, marker: string) =>
    `<p style="mso-list:l0 level1 lfo${n}"><span style="mso-list:Ignore">${marker}</span>item</p>`;
  const root = word(line(1, "1.") + line(2, "1.") + line(2, "•") + "<p>gap</p>" + line(2, "•"));
  expect([...root.children].map((node) => node.localName)).toEqual(["ol", "ol", "ul", "p", "ul"]);
});
test("unconfirmed prefixes and missing parents stay readable", () => {
  const root = word(
    '<p style="mso-list:l0 level1 lfo1">2026. Plans</p><p style="mso-list:l0 level3 lfo1"><span style="mso-list:Ignore">2. </span>Loose</p>',
  );
  expect(root.querySelector("ol")).toBeNull();
  expect(root.textContent).toBe("2026. Plans2. Loose");
});

test("explicit Word list formats work without marker spans and preserve authored digits", () => {
  const root = word(
    "<style>@list l2:level1 {mso-level-number-format:decimal;} @list l2:level2 { mso-level-number-format:bullet; }</style>" +
      '<p style="mso-list:l2 level1 lfo3">2026. Plans</p><p style="mso-list:l2 level2 lfo3">Child</p>',
  );
  expect(root.firstElementChild?.outerHTML).toBe(
    "<ol><li><p>2026. Plans</p><ul><li><p>Child</p></li></ul></li></ol>",
  );
});
