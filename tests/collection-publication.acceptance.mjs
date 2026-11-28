import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { expectNoAccessibilityViolations } from "../apps/admin/e2e/support/accessibility.ts";
import { loadBrowser } from "../scripts/acceptance-browser.mjs";
import { openProductRuntime } from "./support/cross-runtime-fixture.mjs";

const exec = promisify(execFile);
const groups = "/api/v1/admin/collections/posts/publication-groups";

test.each(["node", "worker"])(
  "BP1D %s recovers the reviewed group and builds the corrected retry",
  async (kind) => {
    const output = await mkdtemp(join(tmpdir(), "lace-bp1d-"));
    const deliveries = [];
    const built = [];
    let token, fixture, browser;
    try {
      fixture = await openProductRuntime(kind, {
        publicationQueue: {
          send: async (message) => {
            deliveries.push(message);
          },
        },
        buildTrigger: {
          trigger: async ({ targetVersion }) => {
            if (token) {
              const directory = join(output, String(targetVersion));
              await exec("pnpm", ["exec", "astro", "build", "--outDir", directory], {
                cwd: resolve("apps/site"),
                timeout: 90000,
                env: {
                  ...process.env,
                  ASTRO_TELEMETRY_DISABLED: "1",
                  LACE_SITE_DATA_MODE: "live",
                  LACE_API_BASE_URL: fixture.origin,
                  LACE_BUILD_TOKEN: token,
                  LACE_EXPECTED_PUBLISHED_VERSION: String(targetVersion),
                },
              });
              built.push(targetVersion);
            }
            return { status: "succeeded" };
          },
        },
      });
      const json = async (path, options = {}) => {
        const res = await fixture.call(path, { ...options, cookie: fixture.cookies.admin });
        expect(res.ok, `${options.method ?? "GET"} ${path} returned ${res.status}`).toBe(true);
        return res.json();
      };
      const make = (title, slug) =>
        json("/api/v1/admin/models/posts/entries", {
          method: "POST",
          json: { title, slug, fields: { publishedAt: "2026-11-28" }, blocks: [] },
        });
      const publish = (id, revision) =>
        json(`/api/v1/admin/entries/${id}/publish`, {
          method: "POST",
          json: { expectedRevision: revision },
        });
      const home = (await json("/api/v1/admin/models/home/entries")).items[0];
      await publish(home.id, home.draftRevision);
      const current = await make("Already live", "live");
      await publish(current.id, current.draft.revision);
      await make("First release", "first");
      const failed = await make("Needs review", "corrected");
      await fixture.settle();
      await fixture.dispatch();
      token = (
        await json("/api/v1/admin/api-tokens", {
          method: "POST",
          json: { name: "Local BP1D build" },
        })
      ).token;
      browser = await loadBrowser(resolve("."));
      const context = await browser.newContext({
        baseURL: fixture.origin,
        colorScheme: kind === "node" ? "light" : "dark",
      });
      await context.addCookies(
        fixture.cookies.admin.split("; ").map((pair) => {
          const i = pair.indexOf("=");
          return { url: fixture.origin, name: pair.slice(0, i), value: pair.slice(i + 1) };
        }),
      );
      let page = await context.newPage();
      await page.goto("/admin/content/posts");
      await page.getByRole("checkbox", { name: "Select all loaded entries" }).check();
      const confirm = async () => {
        const received = page.waitForResponse(
          (res) => res.url().endsWith(groups) && res.request().method() === "POST",
        );
        await page.getByRole("button", { name: "Confirm publication" }).click();
        const response = await received;
        expect(response.status()).toBe(202);
        const { groupId } = await response.json();
        await page.waitForURL((url) => url.searchParams.get("group") === groupId);
        return groupId;
      };
      const advance = async () => {
        if (kind === "node") return fixture.runtime.advancePublicationGroups();
        const body = deliveries.shift();
        expect(body).toBeDefined();
        let acked = false;
        await fixture.deliverPublication({
          body,
          attempts: 1,
          ack() {
            acked = true;
          },
          retry() {
            throw new Error("Unexpected delivery retry");
          },
        });
        expect(acked).toBe(true);
      };
      const finish = async (id) => {
        const path = groups + "/" + id;
        let status = await json(path);
        for (let pass = 0; !status.closedAt && pass < 6; pass++) {
          await advance();
          status = await json(path);
        }
        expect(status.closedAt).toBeTruthy();
        await fixture.dispatch();
        const { targetVersion, eventId } = status.receipt;
        expect(eventId).toBeTruthy();
        expect(built.at(-1)).toBe(targetVersion);
        const history = await json("/api/v1/admin/site-builds");
        expect(history.items).toContainEqual(
          expect.objectContaining({ status: "succeeded", targetVersion }),
        );
        return status;
      };
      await page.getByRole("button", { name: "Review publication" }).click();
      await page.getByText("Needs review · Revision 1").waitFor();
      await expectNoAccessibilityViolations(page, "Publication confirmation");
      const firstId = await confirm();
      await page.getByRole("heading", { name: "Publication in progress" }).waitFor();
      await json(`/api/v1/admin/entries/${failed.id}/draft`, {
        method: "PUT",
        json: {
          expectedRevision: 1,
          title: "Concurrent edit",
          slug: "corrected",
          fields: failed.draft.fields,
          blocks: [],
        },
      });
      await advance();
      const partial = await json(groups + "/" + firstId);
      expect(partial.counts.pending).toBe(2);
      expect(partial.receipt).toBeNull();
      expect(built).toHaveLength(0);
      await page.close();
      const first = await finish(firstId);
      expect(first.counts).toEqual({ pending: 0, failed: 1, published: 1, current: 1 });
      const firstOutput = join(output, String(first.receipt.targetVersion), "blog");
      expect(await readFile(join(firstOutput, "first/index.html"), "utf8")).toContain(
        "First release",
      );
      await expect(readFile(join(firstOutput, "corrected/index.html"))).rejects.toMatchObject({
        code: "ENOENT",
      });

      page = await context.newPage();
      await page.goto("/admin/content/posts");
      const results = page.getByRole("region", { name: "Publication results" });
      await results.getByText("1 published · 1 already current · 1 failed · 0 pending").waitFor();
      await results.getByText(/Build for version .* succeeded/u).waitFor();
      await expectNoAccessibilityViolations(page, "Completed collection publication");
      expect(await page.getByRole("checkbox", { name: "Select Concurrent edit" }).isChecked()).toBe(
        true,
      );
      await results.getByRole("link", { name: "Edit Needs review" }).click();
      await page.getByRole("textbox", { name: "Title", exact: true }).fill("Corrected release");
      const save = page.waitForResponse(
        (res) => res.url().endsWith("/draft") && res.request().method() === "PUT",
      );
      await page.getByRole("button", { name: "Save draft" }).click();
      expect((await save).ok()).toBe(true);
      await page.goto("/admin/content/posts");
      await page.getByRole("button", { name: "Review publication" }).click();
      await page.getByText("Corrected release · Revision 3").waitFor();
      const retryId = await confirm();
      expect(retryId).not.toBe(firstId);
      const retry = await finish(retryId);
      expect(retry.counts).toEqual({ pending: 0, failed: 0, published: 1, current: 0 });
      expect(retry.receipt.eventId).not.toBe(first.receipt.eventId);
      expect(built).toEqual([first.receipt.targetVersion, first.receipt.targetVersion + 1]);
      await page.reload();
      await results.getByText("1 published · 0 already current · 0 failed · 0 pending").waitFor();
      await results.getByText(/Build for version .* succeeded/u).waitFor();
      expect(
        await readFile(
          join(output, String(retry.receipt.targetVersion), "blog/corrected/index.html"),
          "utf8",
        ),
      ).toContain("Corrected release");
    } finally {
      await browser?.close();
      await fixture?.close();
      await rm(output, { recursive: true, force: true });
    }
  },
);
