// Small synthetic clipboard pairs with the source-specific structure kept intact.
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const item = (text: string) => ({ type: "listItem", content: [paragraph(text)] });
const list = {
  type: "orderedList",
  content: [
    {
      type: "listItem",
      content: [paragraph("First"), { type: "bulletList", content: [item("Child")] }],
    },
    item("Second"),
  ],
};

export const wordSample = {
  html: `<html><head><meta name="Generator" content="Microsoft Word 16"></head>
  <body><!--StartFragment--><p class="MsoHeading2">Notes</p>
  <p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1"><![if !supportLists]><span style="mso-list:Ignore">1.<span>&nbsp; </span></span><![endif]>First</p>
  <p class="MsoListParagraph" style="mso-list:l0 level2 lfo1"><span style="font-family:Symbol;mso-list:Ignore">·&nbsp;</span>Child</p>
  <p class="MsoListParagraphCxSpLast" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">2. </span>Second</p>
  <p class="MsoNormal">После<o:p></o:p></p><!--EndFragment--></body></html>`,
  text: "Notes\n1. First\n  • Child\n2. Second\nПосле",
  expected: {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
      list,
      paragraph("После"),
    ],
  },
  losses: [],
};

export const docsSample = {
  html: `<b style="font-weight:normal" id="docs-internal-guid-sample"><h2>Notes</h2>
  <p><span style="font-weight:400">Hello </span><span style="font-weight:700;font-style:italic">world</span><br><span style="text-decoration:line-through">old</span> <a href="/guide" rel="noopener nofollow" target="_blank">Guide</a></p>
  <ol start="4"><li><p>First</p></li><ul><li>Child</li></ul><li>Second</li></ol></b>`,
  text: "Notes\nHello world\nold Guide\n4. First\n  • Child\n5. Second",
  expected: {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Hello " },
          { type: "text", text: "world", marks: [{ type: "bold" }, { type: "italic" }] },
          { type: "hardBreak" },
          { type: "text", text: "old", marks: [{ type: "strike" }] },
          { type: "text", text: " " },
          {
            type: "text",
            text: "Guide",
            marks: [{ type: "link", attrs: { href: "/guide", target: "_blank", rel: "nofollow" } }],
          },
        ],
      },
      list,
    ],
  },
  losses: [],
};

const row = (a: string, b: string) => ({
  type: "paragraph",
  content: [{ type: "text", text: a }, { type: "hardBreak" }, { type: "text", text: b }],
});
export const tableSample = {
  html: `<div id="docs-internal-guid-table"><p>Before</p><table><tr><th>A</th><th>B</th></tr><tr><td>C</td><td>D</td></tr></table><img src="https://invalid.example/photo"><object data="file:///ignored"></object><p>After</p></div>`,
  text: "Before\nA\tB\nC\tD\nAfter",
  expected: {
    type: "doc",
    content: [paragraph("Before"), row("A", "B"), row("C", "D"), paragraph("After")],
  },
  losses: ["table", "object"],
};

export const ordinarySample = {
  html: "<!--MsoNormal--><p>Word mso-list Google Docs docs-internal-guid-test</p>",
  text: "Word mso-list Google Docs docs-internal-guid-test",
  expected: {
    type: "doc",
    content: [paragraph("Word mso-list Google Docs docs-internal-guid-test")],
  },
  losses: [],
};
