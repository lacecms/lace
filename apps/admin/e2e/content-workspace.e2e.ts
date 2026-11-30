import type { ContentModelDto } from "@lacecms/contracts";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectContrast } from "./support/contrast.js";
import { tabTo } from "./support/keyboard.js";
import { sessionPath, sessionSummary } from "./support/session.js";

const timestamp = "2026-11-29T12:00:00.000Z";
const editor = { displayName: "Ada Editor", id: "editor" };
const description =
  "A site-specific installation combining projected graphics and motion studies with a field recording. "
    .repeat(5)
    .trim();
const projectFields = {
  order: { label: "Order", required: false, type: "number" },
  year: { label: "Year", required: false, type: "number" },
  description: { label: "Short description", required: false, type: "text" },
  venue: { label: "Venue", required: false, type: "text" },
} as const;
const projectValues = { order: 10, year: 2026, description, venue: "The design studio" };
const projectTitle = "Light and Motion Exhibition";
const baseModel = { blocks: [], fields: {}, version: 1 };
const projectModel = {
  ...baseModel,
  key: "projects",
  kind: "collection",
  label: "Projects",
  route: "/projects/:slug",
  path: "/projects",
  fields: projectFields,
  listFields: ["order", "year", "description", "venue"],
  listOptions: { sortableFields: ["order"], filterableFields: ["venue"] },
} satisfies ContentModelDto;
const models: readonly ContentModelDto[] = [
  { ...baseModel, key: "home", kind: "page", label: "Home", path: "/" },
  { ...baseModel, key: "about", kind: "page", label: "About", path: "/about" },
  projectModel,
  { ...baseModel, key: "notes", kind: "collection", label: "Notes" },
  {
    ...baseModel,
    key: "settings",
    kind: "global",
    label: "Site settings",
    description: "Site name, footer, default accent colour, and search defaults.",
  },
  {
    ...baseModel,
    key: "navigation",
    kind: "global",
    label: "Navigation",
    description: "Header links after the site name, in order.",
  },
];

async function mockContent(page: Page, content = models) {
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === sessionPath)
        return route.fulfill({ json: sessionSummary({ id: "admin", role: "admin" }) });
      if (path === "/api/v1/admin/content-models")
        return route.fulfill({
          json: { items: content },
        });
      if (path === "/api/v1/admin/entries/project-1")
        return route.fulfill({
          json: {
            id: "project-1",
            model: { key: "projects", kind: "collection", route: "/projects/:slug" },
            updatedBy: editor,
            draft: {
              id: "project-draft",
              entryId: "project-1",
              blocks: [],
              createdAt: timestamp,
              fields: projectValues,
              revision: 1,
              slug: "light-and-motion",
              state: "draft",
              title: projectTitle,
              updatedAt: timestamp,
              updatedBy: { id: editor.id, role: "editor" },
            },
          },
        });
      if (path === "/api/v1/admin/models/projects/entries")
        return route.fulfill({
          json: {
            items: [
              {
                draftRevision: 1,
                id: "project-1",
                listValues: projectValues,
                modelKey: "projects",
                slug: "light-and-motion",
                status: "draft",
                title: projectTitle,
                updatedAt: timestamp,
                updatedBy: editor,
              },
            ],
            totals: { all: 63, changed: 0, draft: 11, published: 52 },
          },
        });
      const model = content.find((item) => path === `/api/v1/admin/models/${item.key}/entries`);
      if (model === undefined) return route.fulfill({ json: {} });
      const singleton = model.kind !== "collection";
      return route.fulfill({
        json: {
          items: singleton
            ? [
                {
                  draftRevision: 1,
                  id: `${model.key}-1`,
                  listValues: {},
                  modelKey: model.key,
                  status: "published",
                  publishedAt: timestamp,
                  publishedSnapshotId: `${model.key}-published`,
                  title: model.key,
                  updatedAt: timestamp,
                  updatedBy: editor,
                },
              ]
            : [],
          totals: { all: Number(singleton), changed: 0, draft: 0, published: Number(singleton) },
        },
      });
    },
  );
}

async function cardPositions(cards: Locator) {
  return cards.evaluateAll((items) =>
    items.map((card) => {
      const { left, top } = card.getBoundingClientRect();
      return { left: Math.round(left), top: Math.round(top) };
    }),
  );
}

async function expectNoHorizontalPageScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`Content fits small laptops in ${theme} and the active navigation stays visible`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem("lace:admin-theme", value), theme);
    await mockContent(page);
    await page.goto("/admin/content");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const main = page.getByRole("main");
    const cards = main.getByRole("article");
    await expect(cards).toHaveCount(6);
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("banner")).toHaveCount(0);
      await expect(main.getByRole("heading", { level: 1, name: "Content" })).toBeVisible();
      for (const name of ["Pages", "Collections", "Globals"]) {
        const section = main.getByRole("region", { name, exact: true });
        const pair = section.getByRole("article");
        const [first, second] = await cardPositions(pair);
        expect(first!.top).toBe(second!.top);
        expect(first!.left).toBeLessThan(second!.left);
        const [last, sectionBounds] = await Promise.all([
          pair.last().boundingBox(),
          section.boundingBox(),
        ]);
        expect(last!.x + last!.width).toBeCloseTo(sectionBounds!.x + sectionBounds!.width, 0);
        await expect(pair.first()).toBeInViewport({ ratio: 1 });
        await expect(pair.last()).toBeInViewport({ ratio: 1 });
      }
      await expectNoHorizontalPageScroll(page);
    }
    const active = page.getByRole("complementary").getByRole("link", { name: "Content" });
    await expect(active).toHaveAttribute("aria-current", "page");
    await active.hover();
    await expectContrast(active, "before", 3);
    await active.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(active).toBeFocused();
    await expectContrast(active, "before", 3);
    await expectContrast(active, "outline", 3);

    const home = main.getByRole("link", { name: "Home", exact: true });
    await home.hover();
    await tabTo(page, home);
    await expectContrast(home, "after-outline", 3);
    const homeCard = cards.filter({ has: page.getByRole("link", { name: "Home", exact: true }) });
    const published = homeCard.getByText("Published", { exact: true });
    await expectContrast(published, "text", 4.5);
    await expect(published).toHaveCSS("font-size", "12px");
    await expectContrast(homeCard.locator("time"), "text", 4.5);
    await expect(home).toHaveCSS("font-size", "15px");
    await expect(homeCard.locator("time")).toHaveCSS("font-size", "12px");

    await page.setViewportSize({ width: 375, height: 720 });
    const positions = await cardPositions(cards);
    expect(new Set(positions.map(({ left }) => left)).size).toBe(1);
    expect(new Set(positions.map(({ top }) => top)).size).toBe(6);
    await expectNoHorizontalPageScroll(page);
    const trigger = page.getByRole("button", { name: "Open navigation" });
    await trigger.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Navigation" });
    const sheetCurrent = sheet.getByRole("link", { name: "Content" });
    await expect(sheetCurrent).toHaveAttribute("aria-current", "page");
    await expectContrast(sheetCurrent, "before", 3);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

  test(`collection columns and active filters stay usable in ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("lace:admin-theme", value), theme);
    await mockContent(page);
    await page.goto("/admin/content/projects?status=draft");
    const toolbar = page.getByRole("group", { name: "Collection list controls" });
    const draft = toolbar.getByRole("button", { name: "Draft 11" });
    const table = page.getByRole("table", { name: "Projects entries" });
    const title = table.getByRole("link", { name: projectTitle, exact: true });
    const preview = table.getByText(description, { exact: true });
    const status = table.getByText("Draft", { exact: true });
    const scrollRegion = page.getByRole("region", { name: "Projects entries table" });
    await expect(draft).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/status=draft/u);
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(status).toBeInViewport({ ratio: 1 });
      expect((await title.boundingBox())!.width).toBeGreaterThan(
        (await preview.boundingBox())!.width,
      );
      expect(await preview.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
        true,
      );
      await expectNoHorizontalPageScroll(page);
    }
    await draft.hover();
    await expectContrast(draft, "after", 3);
    await draft.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(draft).toBeFocused();
    await expectContrast(draft, "after", 3);
    await expectContrast(draft, "outline", 3);

    await page.setViewportSize({ width: 375, height: 720 });
    const search = toolbar.getByRole("searchbox", { name: "Search entries" });
    const sort = toolbar.getByRole("combobox", { name: "Sort entries" });
    await expect(sort).toBeVisible();
    await expect(search).toBeVisible();
    await expect(toolbar.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
    expect((await search.boundingBox())!.y).toBeGreaterThan((await sort.boundingBox())!.y);
    await tabTo(page, scrollRegion);
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => scrollRegion.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
    const actions = table.getByRole("button", { name: `Actions for ${projectTitle}` });
    await tabTo(page, actions);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(actions).toBeFocused();
    await expectNoHorizontalPageScroll(page);
    await title.click();
    await expect(page.getByLabel("Short description", { exact: true })).toHaveValue(description);
  });
}

test("a wider overview adds a third column and long labels reflow under constraint", async ({
  page,
}) => {
  const label = "LongUnbrokenGlobalLabel".repeat(10);
  const extra: ContentModelDto = {
    blocks: [],
    fields: {},
    kind: "global",
    key: "footer",
    label,
    version: 1,
  };
  await mockContent(page, [...models, extra]);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/admin/content");
  const globals = page.getByRole("region", { name: "Globals", exact: true });
  const cards = globals.getByRole("article");
  await expect(cards).toHaveCount(3);
  const wide = await cardPositions(cards);
  expect(new Set(wide.map(({ left }) => left)).size).toBe(3);
  expect(new Set(wide.map(({ top }) => top)).size).toBe(1);
  await expect(globals.getByRole("link")).toHaveText(["Site settings", "Navigation", label]);
  for (const width of [520, 375]) {
    await page.setViewportSize({ width, height: 720 });
    const narrow = await cardPositions(cards);
    expect(new Set(narrow.map(({ left }) => left)).size).toBe(1);
    const fits = await cards.last().evaluate((card) => card.scrollWidth <= card.clientWidth);
    expect(fits).toBe(true);
    await expectNoHorizontalPageScroll(page);
  }
});

test("the whole Content card is a keyboard and pointer navigation target", async ({ page }) => {
  await mockContent(page);
  await page.goto("/admin/content");
  const main = page.getByRole("main");
  const link = main.getByRole("link", { name: "Projects", exact: true });
  const card = main
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: "Projects", exact: true }) });
  await expect(link).toBeVisible();
  await tabTo(page, link);
  const focus = await link.evaluate((element) => {
    const style = getComputedStyle(element, "::after");
    return {
      width: Number.parseFloat(style.width),
      outline: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
    };
  });
  const bounds = await card.boundingBox();
  expect(focus.width).toBeGreaterThan(bounds!.width - 4);
  expect(focus.outline).toBe("solid");
  expect(focus.outlineWidth).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/content\/projects$/u);

  await page.goto("/admin/content");
  await expect(card).toBeVisible();
  const pointerBounds = (await card.boundingBox())!;
  await page.mouse.click(
    pointerBounds.x + pointerBounds.width - 12,
    pointerBounds.y + pointerBounds.height - 12,
  );
  await expect(page).toHaveURL(/\/admin\/content\/projects$/u);
});
