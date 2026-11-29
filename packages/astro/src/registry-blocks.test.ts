import {
  builtInBlocks,
  defineBlock,
  field,
  listLayoutItemFields,
  listLayoutSettings,
  listLayoutSettingsVisibility,
} from "@lacecms/content";
import { defineBlockMap } from "@lacecms/render";
import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { defaultTreeAdapter, parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { expect, test } from "vitest";
// The registry sources exactly as `lace add block` installs them.
import LinkBlock from "../../../registry/astro/link/LinkBlock.astro";
import CtaBlock from "../../../registry/astro/cta/CtaBlock.astro";
import GalleryBlock from "../../../registry/astro/gallery/GalleryBlock.astro";
import HeroBlock from "../../../registry/astro/hero/HeroBlock.astro";
import ImageBlock from "../../../registry/astro/image/ImageBlock.astro";
import NavigationBlock from "../../../registry/astro/navigation/NavigationBlock.astro";
import VideoEmbedBlock from "../../../registry/astro/videoEmbed/VideoEmbedBlock.astro";
import CardList from "../test-fixtures/CardList.astro";
import Blocks from "../test-fixtures/Blocks.astro";

const blocks = defineBlockMap({
  link: { component: LinkBlock, definition: builtInBlocks.link },
  cta: { component: CtaBlock, definition: builtInBlocks.cta },
  videoEmbed: { component: VideoEmbedBlock, definition: builtInBlocks.videoEmbed },
  gallery: { component: GalleryBlock, definition: builtInBlocks.gallery },
  hero: { component: HeroBlock, definition: builtInBlocks.hero },
  image: { component: ImageBlock, definition: builtInBlocks.image },
  navigation: { component: NavigationBlock, definition: builtInBlocks.navigation },
});

const media = {
  bare: {
    alt: null,
    caption: null,
    focalPoint: null,
    height: null,
    url: "https://media.example/bare.png",
    width: null,
  },
  studio: {
    alt: "Media alt",
    caption: "Media caption",
    focalPoint: { x: 0.25, y: 0.4 },
    height: 600,
    url: "https://media.example/studio.png",
    width: 800,
  },
};

function block(
  type: string,
  data: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
) {
  const schemaVersion = builtInBlocks[type as keyof typeof builtInBlocks]?.version ?? 1;
  return { data, key: `${type}-1`, position: 0, schemaVersion, type, ...overrides };
}

// The adapter's hoisted module script, which the container emits in place.
const videoScript =
  /<script type="module" src="[^"]*\/packages\/astro\/src\/LaceVideo\.astro\?astro&type=script&index=0&lang\.ts"><\/script>/gu;

async function render(entryBlocks: ReturnType<typeof block>[], options?: Record<string, unknown>) {
  return (await renderWithScripts(entryBlocks, options)).replace(videoScript, "");
}

async function renderWithScripts(
  entryBlocks: ReturnType<typeof block>[],
  { path = "/", ...entry }: Record<string, unknown> = {},
) {
  const container = await AstroContainer.create();
  return container.renderToString(Blocks, {
    props: {
      blocks,
      entry: {
        blocks: entryBlocks,
        id: "entry-1",
        media: (id: string) => media[id as keyof typeof media],
        modelKey: "home",
        ...entry,
      },
    },
    request: new Request(`https://site.example${path}`),
  });
}

const navigation = {
  links: [
    { label: "Home", url: "/" },
    {
      children: [
        { label: "Guide", url: "/guide" },
        { label: "API", url: "https://api.example/" },
      ],
      label: "Docs",
      url: "/docs",
    },
    { children: [{ label: "About", url: "/about" }], label: "Company" },
  ],
  name: "Main",
};

type HtmlElement = DefaultTreeAdapterTypes.Element;

function elements(parent: DefaultTreeAdapterTypes.ParentNode, tag: string): HtmlElement[] {
  return parent.childNodes
    .filter(defaultTreeAdapter.isElementNode)
    .flatMap((element) => [
      ...(element.tagName === tag ? [element] : []),
      ...elements(element, tag),
    ]);
}

function attribute(element: HtmlElement, name: string): string | undefined {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function textContent(element: HtmlElement): string {
  return element.childNodes
    .map((node) => {
      if (defaultTreeAdapter.isTextNode(node)) return node.value;
      return defaultTreeAdapter.isElementNode(node) ? textContent(node) : "";
    })
    .join("")
    .trim();
}

function linkDestinations(parent: DefaultTreeAdapterTypes.ParentNode) {
  return elements(parent, "a").map((link) => [textContent(link), attribute(link, "href")]);
}

test("gallery items follow the media alt and caption fallbacks", async () => {
  const html = await render([
    block("gallery", {
      images: [{ alt: "Override", media: "studio" }, { media: "bare" }],
      title: "Studio",
    }),
  ]);
  expect(html).toBe(
    [
      '<main><section class="gallery" data-lace-block="gallery" data-lace-block-key="gallery-1" data-lace-layout-container>',
      '<h2 data-lace-part="title">Studio</h2>',
      '<ul data-lace-part="items" data-lace-layout="grid" data-lace-wrap="true" data-lace-preset="auto" role="list">',
      '<li data-lace-part="item" data-lace-layout-item data-lace-kind="image" data-lace-placement="auto" data-lace-size="fill"><figure><img alt="Override" data-lace-part="media" decoding="async" height="600" loading="lazy" src="https://media.example/studio.png" style="object-position:25% 40%" width="800"><figcaption data-lace-part="caption">Media caption</figcaption></figure></li>',
      // Astro writes an empty alt text as a bare attribute.
      '<li data-lace-part="item" data-lace-layout-item data-lace-kind="image" data-lace-placement="auto" data-lace-size="fill"><figure><img alt data-lace-part="media" decoding="async" loading="lazy" src="https://media.example/bare.png"></figure></li>',
      "</ul></section></main>",
    ].join(""),
  );
});

test("gallery items open their own lightboxes when the setting is on", async () => {
  const images = [{ media: "studio" }, { alt: "Second", media: "bare" }];
  const off = await render([block("gallery", { images }, { key: "shots" })]);
  expect(off).not.toContain("<button");
  expect(off).not.toContain("<dialog");
  const html = await render([
    block("gallery", { images }, { key: "shots", settings: { lightbox: true } }),
  ]);
  expect([...html.matchAll(/<dialog[^>]* id="([^"]+)"/gu)].map((match) => match[1])).toEqual([
    "lace-lightbox-entry-1-shots-0",
    "lace-lightbox-entry-1-shots-1",
  ]);
  expect(html).toContain('aria-label="Open full-size image: Media alt"');
  expect(html).toContain('aria-label="Open full-size image: Second"');
  expect(html).toContain(
    '<img alt="Media alt" data-lace-part="lightbox-media" decoding="async" height="600" loading="lazy" src="https://media.example/studio.png" width="800">',
  );
});

test("gallery video items render embed players and keep image dialog indexes", async () => {
  const video = {
    kind: "video",
    videoUrl: "https://vimeo.com/123/abc",
    videoTitle: "<Studio & team>",
    aspectRatio: "4:5",
    caption: "Spring",
    playback: "player",
  };
  const html = await render([
    block(
      "gallery",
      { images: [{ media: "studio" }, video, { media: "bare", link: "/work" }, { media: "bare" }] },
      { key: "shots", settings: { lightbox: true } },
    ),
  ]);
  expect([...html.matchAll(/<dialog[^>]* id="([^"]+)"/gu)].map((match) => match[1])).toEqual([
    "lace-lightbox-entry-1-shots-0",
    "lace-lightbox-entry-1-shots-3",
  ]);
  const items = [...html.matchAll(/<li data-lace-part="item"[^>]*>[\s\S]*?<\/li>/gu)].map(
    (match) => match[0],
  );
  expect(items.map((item) => /data-lace-kind="(\w+)"/u.exec(item)![1])).toEqual([
    "image",
    "video",
    "image",
    "image",
  ]);
  const cell = items[1]!;
  expect(cell).toContain(
    '<figure data-lace-video data-lace-video-instance data-lace-aspect-ratio="4:5" data-lace-playback="player">',
  );
  expect(cell).toContain('src="https://player.vimeo.com/video/123?h=abc"');
  expect(cell).toContain('title="<Studio &amp; team>"');
  expect(cell).toContain('loading="lazy"');
  expect(cell).toContain('allow="fullscreen; picture-in-picture; encrypted-media"');
  expect(cell).not.toContain("autoplay");
  expect(cell).toContain('<figcaption data-lace-part="caption">Spring</figcaption>');
  expect(cell).toContain(
    '<a data-lace-part="source" href="https://vimeo.com/123/abc">Watch on Vimeo</a>',
  );
  expect(cell).not.toContain("<img");
  expect(cell).not.toContain("<button");
  expect(html).not.toContain("<style");
  expect(html).not.toContain("aspect-ratio:");

  // The player matches the videoEmbed block's iframe for the same URL and title.
  const embed = await render([
    block("videoEmbed", { url: video.videoUrl, title: video.videoTitle }),
  ]);
  const iframe = (markup: string) => /<iframe[^>]*>/u.exec(markup)![0];
  expect(iframe(cell)).toBe(iframe(embed));
});

test.each(["player", "ambient"])("gallery %s video items cover the fallbacks", async (playback) => {
  const html = await render([
    block("gallery", {
      images: [
        {
          kind: "video",
          videoUrl: "https://youtu.be/dQw4w9WgXcQ",
          videoTitle: "Film",
          playback,
          aspectRatio: "1:1",
          media: "studio",
        },
      ],
    }),
  ]);
  expect(html).toContain(`data-lace-playback="${playback}"`);
  expect(html).toContain('data-lace-aspect-ratio="1:1"');
  expect(html).toContain("Watch on YouTube");
  expect(html).not.toContain("<figcaption");
  // A stale hidden media value is never rendered.
  expect(html).not.toContain("studio.png");
  const live = html
    .replace(/<template[^>]*>[\s\S]*?<\/template>/gu, "")
    .replace(/<noscript>[\s\S]*?<\/noscript>/gu, "");
  expect((live.match(/<iframe/gu) ?? []).length).toBe(playback === "player" ? 1 : 0);
  expect(html.includes("data-lace-ambient-template")).toBe(playback === "ambient");
  expect(html.includes("<noscript>")).toBe(playback === "ambient");
  if (playback === "ambient") {
    expect(html).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('allow="autoplay; encrypted-media"');
  }
});

test("an image block with the lightbox on wraps its image and keeps the caption last", async () => {
  const html = await render([
    block("image", { media: "studio" }, { key: "photo", settings: { lightbox: true } }),
  ]);
  expect(html).toBe(
    [
      '<main><figure data-lace-block="image" data-lace-block-key="photo">',
      '<button aria-haspopup="dialog" aria-label="Open full-size image: Media alt" command="show-modal" commandfor="lace-lightbox-entry-1-photo" data-lace-part="lightbox-trigger" type="button">',
      '<img alt="Media alt" data-lace-part="media" decoding="async" height="600" loading="lazy" src="https://media.example/studio.png" style="object-position:25% 40%" width="800">',
      "</button>",
      '<dialog aria-label="Media alt" closedby="any" data-lace-part="lightbox" id="lace-lightbox-entry-1-photo">',
      '<button command="close" commandfor="lace-lightbox-entry-1-photo" data-lace-part="lightbox-close" type="button">Close</button>',
      '<img alt="Media alt" data-lace-part="lightbox-media" decoding="async" height="600" loading="lazy" src="https://media.example/studio.png" width="800">',
      "</dialog>",
      '<figcaption data-lace-part="caption">Media caption</figcaption></figure></main>',
    ].join(""),
  );
});

test("an image block with the default setting renders no lightbox", async () => {
  const html = await render([block("image", { alt: "Block alt", media: "studio" })]);
  expect(html).toBe(
    '<main><figure data-lace-block="image" data-lace-block-key="image-1"><img alt="Block alt" data-lace-part="media" decoding="async" height="600" loading="lazy" src="https://media.example/studio.png" style="object-position:25% 40%" width="800"><figcaption data-lace-part="caption">Media caption</figcaption></figure></main>',
  );
});

test("a linked image opens its link instead of the lightbox", async () => {
  const html = await render([
    block(
      "image",
      { alt: "Kitchen", link: "/work/kitchen", media: "studio" },
      { key: "photo", settings: { lightbox: true } },
    ),
  ]);
  expect(html).toBe(
    [
      '<main><figure data-lace-block="image" data-lace-block-key="photo">',
      '<a data-lace-part="link" href="/work/kitchen">',
      '<img alt="Kitchen" data-lace-part="media" decoding="async" height="600" loading="lazy" src="https://media.example/studio.png" style="object-position:25% 40%" width="800">',
      "</a>",
      '<figcaption data-lace-part="caption">Media caption</figcaption></figure></main>',
    ].join(""),
  );
});

test("a gallery mixes lightbox items and linked items", async () => {
  const html = await render([
    block(
      "gallery",
      { images: [{ media: "studio" }, { link: "https://example.com/", media: "studio" }] },
      { key: "shots", settings: { lightbox: true } },
    ),
  ]);
  expect([...html.matchAll(/<dialog[^>]* id="([^"]+)"/gu)].map((match) => match[1])).toEqual([
    "lace-lightbox-entry-1-shots-0",
  ]);
  expect(html).toContain(
    '<a data-lace-part="link" href="https://example.com/"><img alt="Media alt" data-lace-part="media"',
  );
  expect(html.match(/data-lace-part="lightbox-trigger"/gu)).toHaveLength(1);
});

test("a linked image without alt text is named by its caption, then its URL", async () => {
  const html = await render([
    block("gallery", {
      images: [
        { caption: "Before", link: "/before", media: "bare" },
        { link: "/after", media: "bare" },
      ],
    }),
    block("image", { link: "/solo", media: "bare" }, { key: "solo" }),
  ]);
  expect(html).toContain('<a aria-label="Before" data-lace-part="link" href="/before">');
  expect(html).toContain('<a aria-label="/after" data-lace-part="link" href="/after">');
  expect(html).toContain('<a aria-label="/solo" data-lace-part="link" href="/solo">');
});

test("the hero image loads eagerly with high priority and no lightbox", async () => {
  const html = await render([block("hero", { heading: "Welcome", image: "studio" })]);
  expect(html).toContain(
    '<img alt="Media alt" data-lace-part="media" decoding="async" fetchpriority="high" height="600" loading="eager" src="https://media.example/studio.png" style="object-position:25% 40%" width="800">',
  );
  expect(html).not.toContain("<dialog");
});

test("a gallery item caption overrides the media caption", async () => {
  const html = await render([
    block("gallery", { images: [{ caption: "Item caption", media: "studio" }] }),
  ]);
  expect(html).toContain('alt="Media alt"');
  expect(html).toContain('<figcaption data-lace-part="caption">Item caption</figcaption>');
  expect(html).not.toContain("Media caption");
});

test("a gallery without a title carries its anchor and class name", async () => {
  const html = await render([
    block("gallery", { images: [{ media: "bare" }] }, { anchor: "photos", className: "wide" }),
  ]);
  expect(html).toContain(
    '<section class="gallery wide" data-lace-block="gallery" data-lace-block-key="gallery-1" data-lace-layout-container id="photos">',
  );
  expect(html).not.toContain('data-lace-part="title"');
});

test("navigation renders links and one-level submenu disclosures", async () => {
  const html = await render([block("navigation", navigation)]);
  const navigations = elements(parseFragment(html), "nav");
  expect(navigations).toHaveLength(1);
  const [nav] = navigations;
  assert(nav);
  expect(attribute(nav, "aria-label")).toBe("Main");
  expect(attribute(nav, "class")?.split(/\s+/u)).toContain("navigation");
  expect(attribute(nav, "data-lace-block")).toBe("navigation");
  expect(attribute(nav, "data-lace-block-key")).toBe("navigation-1");
  expect(elements(nav, "ul").map((list) => attribute(list, "data-lace-part"))).toEqual([
    "list",
    "children",
    "children",
  ]);
  expect(elements(nav, "li").map((item) => attribute(item, "data-lace-part"))).toEqual([
    "item",
    "item",
    "item",
    "item",
    "item",
    "item",
    "item",
  ]);

  const links = elements(nav, "a");
  expect(links.map((link) => attribute(link, "data-lace-part"))).toEqual([
    "link",
    "link",
    "link",
    "link",
    "link",
  ]);
  expect(linkDestinations(nav)).toEqual([
    ["Home", "/"],
    ["Docs", "/docs"],
    ["Guide", "/guide"],
    ["API", "https://api.example/"],
    ["About", "/about"],
  ]);
  expect(
    links.filter((link) => attribute(link, "aria-current") === "page").map(textContent),
  ).toEqual(["Home"]);

  const submenus = elements(nav, "details");
  expect(submenus.map((submenu) => attribute(submenu, "data-lace-part"))).toEqual([
    "submenu",
    "submenu",
  ]);
  expect(submenus.map((submenu) => elements(submenu, "summary").map(textContent))).toEqual([
    ["Docs"],
    ["Company"],
  ]);
  expect(elements(nav, "summary").map((summary) => attribute(summary, "data-lace-part"))).toEqual([
    "toggle",
    "toggle",
  ]);
  expect(submenus.map((submenu) => linkDestinations(submenu))).toEqual([
    [
      ["Docs", "/docs"],
      ["Guide", "/guide"],
      ["API", "https://api.example/"],
    ],
    [["About", "/about"]],
  ]);
});

test("navigation marks only a root-relative link to the current page", async () => {
  const html = await render(
    [
      block("navigation", {
        links: [
          { label: "About", url: "/about" },
          { label: "Team", url: "/about#team" },
          { label: "Absolute", url: "https://site.example/about" },
          { label: "Query", url: "/about?tab=1" },
        ],
      }),
    ],
    { path: "/about/" },
  );
  const current = elements(parseFragment(html), "a").filter(
    (link) => attribute(link, "aria-current") === "page",
  );
  expect(current.map((link) => [textContent(link), attribute(link, "href")])).toEqual([
    ["About", "/about"],
  ]);
});

test("an unnamed navigation has no accessible name and a label-only link is text", async () => {
  const html = await render([
    block("navigation", { links: [{ label: "Sections" }, { children: [], label: "Empty" }] }),
  ]);
  const [nav] = elements(parseFragment(html), "nav");
  assert(nav);
  expect(attribute(nav, "aria-label")).toBeUndefined();
  const labels = elements(nav, "span").filter(
    (span) => attribute(span, "data-lace-part") === "label",
  );
  expect(labels.map(textContent)).toEqual(["Sections", "Empty"]);
  expect(linkDestinations(nav)).toEqual([]);
  expect(elements(nav, "details")).toEqual([]);
});

test("a layout renders a published global's visible blocks in order", async () => {
  const html = await render(
    [
      block(
        "navigation",
        { links: [{ label: "First", url: "/first" }] },
        { key: "a", position: 1 },
      ),
      block("navigation", { links: [{ label: "Hidden", url: "/x" }] }, { hidden: true, key: "b" }),
      block("navigation", { links: [{ label: "Second", url: "/second" }] }, { key: "c" }),
    ],
    { id: "navigation-entry", modelKey: "navigation", publishedAt: "2026-10-13T00:00:00.000Z" },
  );
  expect([...html.matchAll(/data-lace-block-key="([^"]+)"/gu)].map((match) => match[1])).toEqual([
    "a",
    "c",
  ]);
  expect(html).not.toContain("Hidden");
});

test("a global block without a renderer fails with the global's identity", async () => {
  await expect(
    render([block("carousel", {}, { key: "c" })], {
      id: "navigation-entry",
      modelKey: "navigation",
    }),
  ).rejects.toMatchObject({
    code: "unknown_block_type",
    context: { blockKey: "c", entryId: "navigation-entry", modelKey: "navigation" },
  });
});

test("Gallery emits validated shared hooks for every mode and preset without inline layout styles", async () => {
  for (const layoutMode of ["grid", "flex-row", "flex-column"])
    for (const layoutPreset of [
      "auto",
      "columns-2",
      "columns-3",
      "columns-4",
      "narrow-wide",
      "wide-narrow",
    ]) {
      const html = await render([
        block(
          "gallery",
          { images: [{ media: "bare" }] },
          { settings: { layoutMode, layoutPreset, layoutWrap: false } },
        ),
      ]);
      expect(html).toContain(
        `data-lace-layout="${layoutMode}" data-lace-wrap="false" data-lace-preset="${layoutPreset}"`,
      );
      expect(html).toContain('data-lace-part="item" data-lace-layout-item');
      expect(html).not.toMatch(/style=|<style|<script/);
    }
  const imagesOnly = await renderWithScripts([block("gallery", { images: [{ media: "bare" }] })]);
  expect(imagesOnly).not.toContain("<script");
  const withVideo = await renderWithScripts([
    block("gallery", {
      images: [{ kind: "video", videoTitle: "Tour", videoUrl: "https://vimeo.com/76979871" }],
    }),
  ]);
  expect(withVideo.match(videoScript)).toHaveLength(1);
  expect(withVideo.replace(videoScript, "")).not.toContain("<script");
  expect(withVideo).toContain('data-lace-aspect-ratio="16:9" data-lace-playback="ambient"');
});

test("gallery items expose their placement and image size hooks", async () => {
  const html = await render([
    block("gallery", {
      images: [
        { media: "studio" },
        { media: "studio", placement: "end", size: "natural" },
        {
          kind: "video",
          placement: "full",
          videoTitle: "Tour",
          videoUrl: "https://vimeo.com/76979871",
        },
      ],
    }),
  ]);
  const items = html.match(/<li data-lace-part="item"[^>]*>/gu);
  expect(items).toEqual([
    '<li data-lace-part="item" data-lace-layout-item data-lace-kind="image" data-lace-placement="auto" data-lace-size="fill">',
    '<li data-lace-part="item" data-lace-layout-item data-lace-kind="image" data-lace-placement="end" data-lace-size="natural">',
    '<li data-lace-part="item" data-lace-layout-item data-lace-kind="video" data-lace-placement="full">',
  ]);
  // Gallery video items default to ambient playback.
  expect(html).toContain('data-lace-playback="ambient"');
});

test("a natural gallery image requests its own width", async () => {
  // Astro's own sharp generates the originals the local media server returns.
  const sharp = createRequire(createRequire(import.meta.url).resolve("astro/package.json"))(
    "sharp",
  );
  const original = await sharp({
    create: { background: "#3a6", channels: 3, height: 300, width: 405 },
  })
    .jpeg()
    .toBuffer();
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "image/jpeg" });
    response.end(original);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const sourced = (id: string, width: number, height: number) => ({
      alt: id,
      caption: null,
      focalPoint: null,
      height,
      mimeType: "image/jpeg",
      sourceUrl: `${origin}/api/v1/public/media/${id}`,
      url: `https://cms.example/api/v1/public/media/${id}`,
      width,
    });
    const library = { natural: sourced("natural", 405, 300), filled: sourced("filled", 405, 300) };
    const html = await render(
      [
        block(
          "gallery",
          { images: [{ media: "natural", size: "natural" }, { media: "filled" }] },
          { settings: { layoutPreset: "columns-2" } },
        ),
      ],
      { media: (id: string) => library[id as keyof typeof library] },
    );
    const images = html.match(/<img [^>]*data-lace-part="media"[^>]*>/gu) ?? [];
    expect(images).toHaveLength(2);
    expect(images[0]).toContain('width="405"');
    expect(images[0]).toContain('height="300"');
    expect(images[0]).toContain('sizes="(max-width: 405px) 100vw, 405px"');
    expect(images[0]).toMatch(/srcset="\S+ 405w"/u);
    expect(images[1]).toContain('sizes="100vw"');
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("an unrelated card list uses the same scalar settings and layout hooks", async () => {
  const definition = defineBlock({
    type: "cardList",
    version: 1,
    fields: {
      cards: field.list({
        defaultValue: [],
        item: field.group({ fields: { title: field.text(), ...listLayoutItemFields() } }),
      }),
    },
    settings: listLayoutSettings(),
    settingsVisibility: listLayoutSettingsVisibility(),
  });
  const container = await AstroContainer.create();
  const html = await container.renderToString(Blocks, {
    props: {
      blocks: defineBlockMap({ cardList: { component: CardList, definition } }),
      entry: {
        id: "custom",
        blocks: [
          {
            key: "cards",
            type: "cardList",
            schemaVersion: 1,
            position: 0,
            data: { cards: [{ title: "One" }, { title: "Two", placement: "end" }] },
            settings: { layoutMode: "flex-row", layoutWrap: false, layoutPreset: "columns-2" },
          },
        ],
        media: () => undefined,
        modelKey: "home",
      },
    },
  });
  expect(html).toContain(
    'data-lace-layout="flex-row" data-lace-wrap="false" data-lace-preset="columns-2"',
  );
  expect(html).toContain(
    '<li data-lace-layout-item data-lace-placement="auto">One<ul><li>Nested list</li></ul></li>',
  );
  expect(html).toContain('<li data-lace-layout-item data-lace-placement="end">Two');
  expect(html).not.toContain("gallery");
});

test("video embeds render canonical iframes or inert optimized previews", async () => {
  const direct = await render([
    block(
      "videoEmbed",
      {
        url: "https://youtu.be/dQw4w9WgXcQ?autoplay=1",
        title: "<Studio & team>",
        caption: "<Caption>",
      },
      { anchor: "film", className: "wide" },
    ),
  ]);
  expect(direct).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"');
  expect(direct).toContain('loading="lazy"');
  expect(direct).toContain('title="<Studio &amp; team>"');
  expect(direct).toContain('id="film"');
  expect(direct).toContain('class="video-embed wide"');
  expect(direct).toContain('data-lace-aspect-ratio="16:9" data-lace-playback="player"');
  expect(direct).toContain('referrerpolicy="strict-origin-when-cross-origin"');
  expect(direct).toContain('allow="fullscreen; picture-in-picture; encrypted-media"');
  expect(direct).not.toContain("autoplay;");
  expect(direct).toContain("&lt;Caption&gt;");
  const preview = await render([
    block("videoEmbed", {
      url: "https://vimeo.com/123/abc",
      title: "Studio",
      poster: "studio",
    }),
  ]);
  expect(preview).toContain('aria-label="Load video: Studio"');
  expect(preview).toContain("<template data-lace-video-template>");
  expect(preview).toContain('src="https://player.vimeo.com/video/123?h=abc"');
  expect(preview).toContain("object-position:25% 40%");
  expect(preview).not.toContain("Media caption");
  expect(preview).toContain('data-lace-part="source"');
  const hidden = await render([block("videoEmbed", {}, { hidden: true })]);
  expect(hidden).not.toContain('data-lace-block="videoEmbed"');
});

const resolveLink = (value: string) =>
  value === undefined || value === null || value === ""
    ? { state: "empty" }
    : value === "entry:missing"
      ? { state: "unavailable", targetId: "missing" }
      : value === "entry:target"
        ? { state: "resolved", targetId: "target", href: "/new" }
        : { state: "resolved", href: value };

test.each(["button", "text"])(
  "Link %s preserves its envelope and newTab and degrades to a plain label",
  async (appearance) => {
    const data = { label: "Open page", url: "entry:target" };
    const settings = { appearance, newTab: true };
    const html = await render(
      [block("link", data, { anchor: "next", className: "accent", settings })],
      { link: resolveLink },
    );
    expect(html).toContain('class="link accent"');
    expect(html).toContain(`data-lace-appearance="${appearance}"`);
    expect(html).toContain('id="next"');
    expect(html).toContain(
      'data-lace-part="link" href="/new" target="_blank" rel="noopener noreferrer"',
    );
    expect(html).not.toContain("entry:");
    const unavailable = await render(
      [block("link", { ...data, url: "entry:missing" }, { settings })],
      { link: resolveLink },
    );
    expect(unavailable).toContain('<span data-lace-part="label">Open page</span>');
    expect(unavailable).not.toMatch(/<(?:a|button)\b|tabindex|role=|entry:/u);
  },
);

test("link-aware sources preserve actions, submenus and image lightboxes without raw token output", async () => {
  const authored = [
    block("hero", {
      heading: "Hello",
      primaryActionLabel: "Hero action",
      primaryActionUrl: "entry:missing",
    }),
    block("cta", { heading: "Next", actionLabel: "CTA action", actionUrl: "entry:missing" }),
    block("image", { media: "bare", link: "entry:target" }),
    block(
      "gallery",
      { images: [{ media: "studio", link: "entry:missing" }] },
      { settings: { lightbox: true } },
    ),
    block("navigation", {
      links: [
        {
          label: "Parent",
          url: "entry:missing",
          children: [
            { label: "Child", url: "entry:target" },
            { label: "Unavailable", url: "entry:missing" },
          ],
        },
      ],
    }),
  ];
  const html = await render(authored, { link: resolveLink, path: "/new" });
  expect(html).toContain('<span data-lace-part="label">Hero action</span>');
  expect(html).toContain('<span data-lace-part="label">CTA action</span>');
  expect(html).toContain('aria-label="/new"');
  expect(html).toContain('href="/new"');
  expect(html).toContain('data-lace-part="submenu"');
  expect(html).toContain('aria-current="page"');
  expect(html).toContain('<span data-lace-part="label">Unavailable</span>');
  expect(html).toContain('data-lace-part="lightbox"');
  expect(html).not.toContain("entry:");
  expect(authored[0]!.data.primaryActionUrl).toBe("entry:missing");
});

test.each(["player", "ambient"])(
  "video %s markup covers poster and direct fallbacks",
  async (playback) => {
    for (const poster of [undefined, "bare"]) {
      const html = await render([
        block(
          "videoEmbed",
          { url: "https://vimeo.com/123/abc", title: "Film", ...(poster ? { poster } : {}) },
          { settings: { playback, aspectRatio: "4:5" } },
        ),
      ]);
      expect(html).toContain('data-lace-aspect-ratio="4:5"');
      expect(html).toContain(`data-lace-playback="${playback}"`);
      expect(html).not.toContain("<style");
      expect(html).not.toContain("style=");
      const live = html
        .replace(/<template[^>]*>[\s\S]*?<\/template>/gu, "")
        .replace(/<noscript>[\s\S]*?<\/noscript>/gu, "");
      expect((live.match(/<iframe/gu) ?? []).length).toBe(playback === "player" && !poster ? 1 : 0);
      expect(html.includes("data-lace-ambient-template")).toBe(playback === "ambient");
      expect(html.includes("<noscript>")).toBe(playback === "ambient" && !poster);
      if (playback === "ambient") {
        expect(html).toContain("h=abc&amp;background=1");
        expect(html).toContain('tabindex="-1"');
        expect(html).toContain('allow="autoplay; encrypted-media"');
      }
    }
  },
);
