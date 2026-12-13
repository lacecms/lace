import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test } from "vitest";
import { expectNoAccessibilityViolations } from "../apps/admin/e2e/support/accessibility.ts";
import { tabTo } from "../apps/admin/e2e/support/keyboard.ts";
import { loadBrowser } from "../scripts/acceptance-browser.mjs";
import { openProductRuntime, password } from "./support/cross-runtime-fixture.mjs";

const require = createRequire(new URL("../apps/admin/package.json", import.meta.url));
const { expect } = require("@playwright/test");

async function seed(f) {
  const write = async (path, json, method = "POST") => {
    const response = await f.call("/api/v1/admin/" + path, {
      cookie: f.cookies.admin,
      method,
      json,
    });
    expect(response.ok, path).toBe(true);
    return response.json();
  };
  const draft = (title, slug) => ({
    title,
    slug,
    fields: { publishedAt: "2026-11-28" },
    blocks: [],
  });
  const create = (title, slug) => write("models/posts/entries", draft(title, slug));
  const live = await create("Published article", "published");
  await write("entries/" + live.id + "/publish", { expectedRevision: 1 });
  await create("First draft", "first");
  const stale = await create("Another draft", "another");
  return () =>
    write(
      "entries/" + stale.id + "/draft",
      { ...draft("Concurrent edit", "another"), expectedRevision: 1 },
      "PUT",
    );
}

async function journey(f, browser, width) {
  const changeDraft = await seed(f);
  const context = await browser.newContext({
    baseURL: f.origin,
    viewport: { width, height: 812 },
    colorScheme: width === 375 ? "dark" : "light",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const results = page.getByRole("region", { name: "Move to trash results" });
  const navigation = async () => {
    if (width === 375) await button("Open navigation").click();
  };
  const login = async (role) => {
    await page
      .getByRole("textbox", { name: "Email", exact: true })
      .fill(role + "@cross-runtime.test");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await button("Sign in").click();
    await expect(page.getByRole("heading", { name: "Content", exact: true })).toBeVisible();
  };
  const logout = async () => {
    await navigation();
    await page.getByRole("button", { name: /account menu/u }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(button("Sign in")).toBeVisible();
  };
  const audit = async (screen) => {
    await expectNoAccessibilityViolations(page, f.kind + " " + width + " " + screen);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  };
  await page.goto("/admin/");
  await login("admin");
  await page.goto("/admin/content/posts");
  await page.getByRole("checkbox", { name: "Select all loaded entries" }).check();
  await button("Move to trash").click();
  await expect(dialog).toContainText("2 draft only · 1 published");
  await audit("move selection");
  await button("Move to trash", dialog).click();
  await expect(results).toContainText("0 of 3 processed");
  await changeDraft();
  // Only the fixture advances polling. Stop after one member and reload before closure.
  const advance = () =>
    f.kind === "node" ? f.runtime.advanceTrashGroups() : f.runtime.maintainTrash();
  await advance();
  await page.reload();
  await expect(results).toContainText("1 of 3 processed");
  for (let i = 0; i < 3; i++) await advance();
  await page.reload();
  await expect(results).toContainText("2 moved to trash · 1 failed");
  await expect(results).toContainText("The revision changed");
  await audit("partial move results");
  await button("Review failed moves").click();
  await expect(dialog).toContainText("Concurrent edit");
  await page.keyboard.press("Escape");
  await expect(button("Review failed moves")).toBeFocused();
  await navigation();
  await page.getByRole("link", { name: /Trash.*2 entries/u }).click();
  const list = page.getByRole("list", { name: "Entries in Trash" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await audit("Trash");
  const remove = button("Delete permanently “First draft”");
  await page.getByRole("searchbox", { name: "Search Trash by title" }).fill("First");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await tabTo(page, remove);
  await page.keyboard.press("Enter");
  await dialog.getByRole("textbox").fill("first draft");
  await expect(button("Delete permanently", dialog)).toBeDisabled();
  await dialog.getByRole("textbox").fill("First draft");
  await expect(button("Delete permanently", dialog)).toBeEnabled();
  await audit("single permanent deletion");
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await page.getByRole("checkbox", { name: "Select First draft" }).check();
  for (const action of ["Restore selected", "Delete selected permanently", "Empty trash"]) {
    await button(action).click();
    const confirm = button(action, dialog);
    if (action === "Empty trash")
      await expect(dialog).toContainText("all 2 entries in Trash across all collections");
    if (action !== "Restore selected") {
      await dialog.getByRole("textbox").fill("delete");
      await expect(confirm).toBeDisabled();
      await dialog.getByRole("textbox").fill("DELETE");
    }
    await expect(confirm).toBeEnabled();
    await audit(action);
    await page.keyboard.press("Escape");
    await expect(button(action)).toBeFocused();
  }
  await logout();
  await login("editor");
  await page.goto("/admin/trash");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(results).toHaveCount(0);
  await expect(page.getByRole("button", { name: /permanently|Empty trash/u })).toHaveCount(0);
  await button("Restore “Published article”").click();
  await button("Open entry").click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
    "Published article",
  );
  await button("Entry actions").press("Enter");
  await page.getByRole("menuitem", { name: "Move to trash" }).press("Enter");
  await expect(button("Move to trash", dialog)).toBeEnabled();
  await audit("editor move");
  await button("Move to trash", dialog).click();
  await button("Undo").click();
  await expect(page.getByRole("link", { name: "Published article", exact: true })).toBeVisible();
  await logout();
  const trashRequests = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.startsWith("/api/v1/admin/trash"))
      trashRequests.push(req.method());
  });
  await login("viewer");
  await page.goto("/admin/trash");
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  await expect(list).toHaveCount(0);
  await navigation();
  await expect(page.getByRole("link", { name: /^Trash/u })).toHaveCount(0);
  expect(trashRequests).toEqual([]);
  expect((await f.call("/api/v1/admin/trash", { cookie: f.cookies.viewer })).status).toBe(403);
}

for (const kind of ["node", "worker"]) {
  test.each([1280, 375])(
    `Trash on ${kind} at %ipx recovers partial results and isolates accounts`,
    async (width) => {
      const f = await openProductRuntime(kind);
      let browser;
      try {
        browser = await loadBrowser(resolve("."));
        await journey(f, browser, width);
      } finally {
        await browser?.close();
        await f.close();
      }
    },
  );
}
