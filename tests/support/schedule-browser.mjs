import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import { loadBrowser } from "../../scripts/acceptance-browser.mjs";
import { readCompleteBuildExport } from "../../packages/test-utils/dist/index.js";
import { openProductRuntime } from "./cross-runtime-fixture.mjs";
import { json, createPost, scheduleControl, schedulePath } from "./scheduled-publication.mjs";

const exec = promisify(execFile);
export const editorPath = (id) => "/admin/content/posts/" + id;
export async function signedIn(browser, f, role = "admin") {
  const context = await browser.newContext({ baseURL: f.origin, timezoneId: "UTC" });
  context.setDefaultTimeout(7500);
  await context.addCookies(
    f.cookies[role].split("; ").map((pair) => {
      const i = pair.indexOf("=");
      return { url: f.origin, name: pair.slice(0, i), value: pair.slice(i + 1) };
    }),
  );
  return context.newPage();
}

export async function schedule(page, id, when, review) {
  const stamp = new Date(when).toISOString();
  await page.goto(editorPath(id));
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByLabel("Schedule for later").check();
  await page.getByLabel("Date", { exact: true }).fill(stamp.slice(0, 10));
  await page.getByLabel("Time", { exact: true }).fill(stamp.slice(11, 16));
  await page.getByLabel(/latest saved draft/).check();
  await review?.();
  const accepted = page.waitForResponse(
    (r) => r.url().endsWith(schedulePath(id)) && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "Confirm schedule" }).click();
  const res = await accepted;
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.schedule).toMatchObject({ requestedAt: stamp, state: "pending" });
  return body.schedule;
}
export async function save(page, id, title) {
  await page.goto(editorPath(id));
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/draft") && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  expect((await saved).status()).toBe(200);
}
export async function pendingBuilds(f) {
  const sql =
    "select id, json_extract(payload_json, '$.targetVersion') as version from outbox_events where processed_at is null and json_extract(payload_json, '$.targetVersion') is not null";
  return f.kind === "node"
    ? f.runtime.database.connection.prepare(sql).all()
    : (await f.runtime.settings.database.prepare(sql).all()).results;
}
export async function withLiveSite(kind, run) {
  const control = scheduleControl();
  const output = await mkdtemp(join(tmpdir(), "lace-schedule-"));
  const built = [];
  let f, browser, token;
  const build = async (version, name) => {
    const directory = join(output, name);
    await exec("pnpm", ["exec", "astro", "build", "--outDir", directory], {
      cwd: resolve("apps/site"),
      timeout: 90000,
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: "1",
        LACE_SITE_DATA_MODE: "live",
        LACE_API_BASE_URL: f.origin,
        LACE_BUILD_TOKEN: token,
        LACE_EXPECTED_PUBLISHED_VERSION: String(version),
      },
    });
    const html = await readFile(join(directory, "blog/release/index.html"), "utf8");
    expect(html.includes(token)).toBe(false);
    expect(html).not.toMatch(/scheduleId|requestedAt|Scheduled draft/);
    return html;
  };
  const mode = { fail: false };
  try {
    f = await openProductRuntime(kind, {
      ...control.options,
      buildTrigger: {
        trigger: async ({ targetVersion }) => {
          if (mode.fail) return { status: "failed", reason: "build_failed" };
          built.push({
            version: targetVersion,
            html: await build(targetVersion, String(targetVersion)),
          });
          return { status: "succeeded" };
        },
      },
    });
    token = (await json(f, "api-tokens", { method: "POST", json: { name: "Schedule acceptance" } }))
      .token;
    const home = (await json(f, "models/home/entries")).items[0];
    const { id } = await createPost(f, "Original release", "release");
    for (const [key, expectedRevision] of [
      [home.id, home.draftRevision],
      [id, 1],
    ]) {
      await json(f, "entries/" + key + "/publish", { method: "POST", json: { expectedRevision } });
    }
    await f.settle();
    await f.dispatch();
    const version = await f.runtime.repository.publishedContentVersion();
    expect(built.at(-1)?.html).toContain("Original release");
    browser = await loadBrowser(resolve("."));
    const open = (role) => signedIn(browser, f, role);
    async function checkPublic(title, expectedVersion) {
      const publicEntry = await (await f.call("/api/v1/public/collections/posts/release")).json();
      const { export: site } = await readCompleteBuildExport(fetch, f.origin, token);
      expect(publicEntry.entry.title).toBe(title);
      expect(site.version).toBe(expectedVersion);
      expect(site.entries.find((item) => item.path === "/blog/release")?.title).toBe(title);
      expect(JSON.stringify([publicEntry, site])).not.toMatch(
        /scheduleId|requestedAt|Scheduled draft/,
      );
    }
    const lastOutput = () =>
      readFile(join(output, String(built.at(-1).version), "blog/release/index.html"), "utf8");
    await run({ control, f, id, open, built, build, checkPublic, version, mode, lastOutput });
  } finally {
    await browser?.close();
    await f?.close();
    await rm(output, { recursive: true, force: true });
  }
}
