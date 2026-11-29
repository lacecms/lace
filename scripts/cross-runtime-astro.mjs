import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { assertSecretFree, scanTree } from "./consumer-security.mjs";
import { expected } from "./cross-runtime-api.mjs";
const exec = promisify(execFile);
const { parseHTML } = createRequire(new URL("../apps/docs/package.json", import.meta.url))(
  "linkedom",
);

export function assertPublishedNavigation(html, path) {
  const { document } = parseHTML(html);
  const nav = document.querySelector(
    'header nav.navigation[data-lace-block="navigation"][data-lace-block-key="navigation-one"]',
  );
  assert.equal(nav?.getAttribute("aria-label"), "Main", `${path} published navigation global`);

  const blog = [...nav.querySelectorAll('details[data-lace-part="submenu"]')].find(
    (submenu) =>
      submenu.querySelector('summary[data-lace-part="toggle"]')?.textContent.trim() === "Blog",
  );
  const alpha = blog?.querySelector('ul[data-lace-part="children"] a[href="/blog/alpha"]');
  assert.equal(alpha?.textContent.trim(), "Alpha", `${path} published Blog submenu link`);
}

export async function astroJourney(f, seed) {
  console.info(`Cross-runtime ${f.kind} Astro: build actual authenticated export`);
  const directory = await mkdtemp(join(tmpdir(), `lace-cross-runtime-astro-${f.kind}-`));
  try {
    const sentinel = "static-build-credential-sentinel-security-private-value";
    const secrets = [seed.token, sentinel];
    const built = await exec("pnpm", ["exec", "astro", "build", "--outDir", directory], {
      cwd: resolve("apps/site"),
      timeout: 90000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        LACE_AUTH_SECRET: sentinel,
        AWS_SECRET_ACCESS_KEY: sentinel,
        LACE_SITE_DATA_MODE: "live",
        LACE_API_BASE_URL: f.origin,
        LACE_BUILD_TOKEN: seed.token,
        LACE_PUBLIC_BASE_URL: "https://media.cross-runtime.test/",
        LACE_EXPECTED_PUBLISHED_VERSION: "6",
      },
    });
    assertSecretFree(built.stdout + built.stderr, secrets, `${f.kind} Astro build diagnostics`);
    await scanTree(directory, secrets, `${f.kind} generated static output`);
    const files = (await readdir(directory, { recursive: true, withFileTypes: true }))
      .filter((file) => file.isFile())
      .map((file) => join(file.parentPath, file.name));
    const htmlFiles = files.filter((file) => file.endsWith(".html")).sort();
    const manifest = { routes: [], media: [], variants: [], blocks: {} };
    for (const file of files) {
      const text = await readFile(file, "utf8");
      assert.ok(!text.includes(seed.token), "static output contains build credential");
      assert.doesNotMatch(text, /DRAFT ONLY|UNPUBLISHED SENTINEL|UNPUBLISHED ROUTE CONFLICT/u);
    }
    for (const file of htmlFiles) {
      const path =
        "/" +
        relative(directory, file)
          .replace(/index\.html$/u, "")
          .replace(/\/$/u, "");
      manifest.routes.push(path);
      const html = await readFile(file, "utf8");
      const entry = expected.site.find((entry) => entry.path === path);
      assert.ok(entry, `unexpected route ${path}`);
      assert.ok(html.includes(entry.title), `${path} published title absent`);
      // Entry blocks live in the entry scope; the header holds the navigation global.
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      const keys = [...main.matchAll(/data-lace-block-key="([^"]+)"/gu)].map((m) => m[1]);
      assert.deepEqual(
        keys,
        entry.blocks.map((b) => b.key),
        `${path} block order`,
      );
      manifest.blocks[path] = keys;
      for (const match of html.matchAll(
        /https:\/\/media\.cross-runtime\.test\/api\/v1\/public\/media\/([^"\s<>]+)/gu,
      )) {
        assert.equal(match[1], seed.cover, "unexpected media reference");
        manifest.media.push("<cover>");
      }
      assertPublishedNavigation(html, path);
      // Effective alt text (block or item alt, else the cover's empty alt) and 1×1 dimensions.
      const alts = [];
      for (const [tag] of main.matchAll(/<img\b[^>]*>/gu)) {
        alts.push(/\salt="([^"]*)"/u.exec(tag)?.[1] ?? (/\salt[\s>]/u.test(tag) ? "" : null));
        assert.match(tag, /\sheight="1"/u, `${path} image height`);
        assert.match(tag, /\swidth="1"/u, `${path} image width`);
        // The build fetched the 1×1 cover from the API and emitted one WebP variant.
        const srcset = /\ssrcset="([^"]*)"/u.exec(tag)?.[1];
        assert.match(srcset ?? "", /^\/_astro\/[^\s"]+\.webp 1w$/u, `${path} image variants`);
        assert.ok(
          files.includes(join(directory, srcset.split(" ")[0])),
          `${path} variant file in output`,
        );
        manifest.variants.push("<cover>");
      }
      assert.deepEqual(
        alts,
        { "/": ["Published cover"], "/about": ["Gallery cover", ""] }[path] ?? [],
        `${path} effective alt text`,
      );
    }
    assert.deepEqual(manifest.routes.sort(), expected.routes);
    // Block images use variants; no public media URL is needed without a lightbox.
    assert.deepEqual(manifest.media, []);
    assert.deepEqual(manifest.variants, ["<cover>", "<cover>", "<cover>"]);
    return manifest;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
