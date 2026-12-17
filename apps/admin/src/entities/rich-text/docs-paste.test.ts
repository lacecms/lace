import { expect, test } from "vitest";
import { normalizePaste } from "./normalize-paste.js";
import { docsSample } from "./paste-samples.js";

test("Docs runs preserve spaces, explicit marks, links and the nested list", () => {
  const result = normalizePaste(docsSample.html, document);
  if (result?.kind !== "fragment") throw new Error("Missing Docs fragment");
  expect(result.losses).toEqual(docsSample.losses);
  expect([...result.fragment.children].map((node) => node.outerHTML)).toEqual([
    "<h2>Notes</h2>",
    '<p>Hello <em><strong>world</strong></em><br><s>old</s> <a href="/guide" target="_blank" rel="nofollow">Guide</a></p>',
    "<ol><li><p>First</p><ul><li>Child</li></ul></li><li>Second</li></ol>",
  ]);
});
test("conflicting source clues skip speculative reconstruction", () => {
  const result = normalizePaste(
    '<div id="docs-internal-guid-mixed"><p class="MsoHeading2">Keep <b>this</b></p></div>',
    document,
  );
  if (result?.kind !== "fragment") throw new Error("Missing fragment");
  expect(result.fragment.firstElementChild?.innerHTML).toBe("<p>Keep <strong>this</strong></p>");
});
