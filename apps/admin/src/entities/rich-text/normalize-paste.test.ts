import { expect, test } from "vitest";
import { normalizePaste } from "./normalize-paste.js";
import type { PasteSource } from "./paste-source.js";
import { ordinarySample, tableSample } from "./paste-samples.js";

const extra: PasteSource = {
  matches: (root) => !!root.querySelector("[data-sample]"),
  prepare(root) {
    for (const title of root.querySelectorAll("sample-title")) {
      const heading = root.ownerDocument.createElement("h3");
      heading.append(...title.childNodes);
      heading.setAttribute("onclick", "bad()");
      title.replaceWith(heading);
    }
  },
};

function convert(html: string) {
  const result = normalizePaste("<meta data-sample>" + html, document, [extra]);
  if (result?.kind !== "fragment") throw new Error("Missing fragment");
  const wrapper = document.createElement("template");
  wrapper.content.append(result.fragment);
  return { html: wrapper.innerHTML, losses: result.losses };
}

test("unrecognized markup and internal slices are delegated", () => {
  expect(normalizePaste(ordinarySample.html, document)).toBeUndefined();
  expect(
    normalizePaste('<p data-pm-slice="1 1 []" data-sample>Hello</p>', document, [extra]),
  ).toBeUndefined();
  expect(
    normalizePaste('<a href="/docs-internal-guid-test">MsoNormal</a>', document),
  ).toBeUndefined();
});

test("a new source goes through the same structural and attribute restrictions", () => {
  expect(
    convert(
      `<sample-title>Title</sample-title><blockquote><h2>Quote<br>next</h2></blockquote><hr><h5>Too deep</h5><pre class="language-ts"><code><b>  &lt;x&gt;\t<br>next</b></code></pre>`,
    ).html,
  ).toBe(
    "<h3>Title</h3><blockquote><p>Quote<br>next</p></blockquote><hr><p>Too deep</p><pre>  &lt;x&gt;\t\nnext</pre>",
  );
});

test("unsafe links lose only the mark and safe hrefs stay relative", () => {
  expect(
    convert(
      `<base href="https://invalid.example"><script>bad()</script><style>body{}</style><p id="id" onclick="bad()"><a href="/guide" target="_blank" rel="noopener nofollow" style="color:red">A</a><a href="java&#115;cript:alert(1)">B</a><a href="//host">C</a><a href="entry:post-a">D</a><span hidden>secret</span></p>`,
    ).html,
  ).toBe('<p><a href="/guide" target="_blank" rel="nofollow">A</a>BCD</p>');
});

test("rows and cells stay separate, objects are omitted once", () => {
  expect(convert(tableSample.html)).toEqual({
    html: "<div><p>Before</p><p>A<br>B</p><p>C<br>D</p><p>After</p></div>",
    losses: tableSample.losses,
  });
});

test("malformed tags are repaired and excessive nesting or empty objects request text", () => {
  expect(convert("<p><em>open").html).toBe("<p><em>open</em></p>");
  expect(
    normalizePaste("<p data-sample>" + "<span>".repeat(120) + "deep", document, [extra])?.kind,
  ).toBe("fallback");
  expect(normalizePaste("<p data-sample><img src=x></p>", document, [extra])).toEqual({
    kind: "fallback",
    losses: ["object"],
  });
});
