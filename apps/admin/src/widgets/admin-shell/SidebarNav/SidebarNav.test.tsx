import { screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "@testing-library/user-event";
import {
  entry,
  entryList,
  models,
  renderInRouter,
  renderRoute,
  stubClient as client,
  staticSessionSource,
} from "../../../app/testing/index.js";
import { AdminClientError } from "../../../shared/api/index.js";
import { SidebarNav } from "./index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const nav = () => <SidebarNav onSignOut={() => undefined} signingOut={false} />;

test("desktop and mobile navigation show decorative model icons and kind fallbacks", async () => {
  const user = userEvent.setup();
  const modelList = {
    listQueryLimits: { maxSearchLength: 200, maxLikePatternBytes: null },
    items: [
      ...models.items.map((model) =>
        model.key === "posts" ? { ...model, icon: "future-icon" } : model,
      ),
      {
        blocks: [],
        fields: {},
        version: 1,
        kind: "global" as const,
        key: "navigation",
        label: "Navigation",
        icon: "menu",
      },
      {
        blocks: [],
        fields: {},
        version: 1,
        kind: "global" as const,
        key: "settings",
        label: "Site settings",
        icon: "⚙️",
      },
      {
        blocks: [],
        fields: {},
        version: 1,
        kind: "global" as const,
        key: "footer",
        label: "Footer",
      },
    ],
  };
  renderRoute(
    "/content",
    staticSessionSource({ id: "editor-1", role: "editor" }),
    client({
      listModels: async () => modelList,
      listTrash: async () => ({ ...(await client().listTrash()), total: 14 }),
    }),
  );
  async function expectIcons(surface: HTMLElement) {
    const nav = within(surface);
    expect(await nav.findByRole("link", { name: "Trash, 14 entries" })).toHaveAttribute(
      "href",
      "/admin/trash",
    );
    for (const [name, glyph] of [
      ["Navigation", "menu"],
      ["home", "file-text"],
      ["posts, 1 entry", "layers"],
      ["Footer", "globe"],
    ] as const) {
      const link = await nav.findByRole("link", { name });
      expect(link.querySelector(`svg.lucide-${glyph}`)).toHaveAttribute("aria-hidden", "true");
    }
    const settings = await nav.findByRole("link", { name: "Site settings" });
    expect(within(settings).getByText("⚙️")).toHaveAttribute("aria-hidden", "true");
  }
  await expectIcons(await screen.findByRole("complementary", { name: "Admin navigation" }));
  await user.click(screen.getByRole("button", { name: "Open navigation" }));
  await expectIcons(await screen.findByRole("dialog", { name: "Navigation" }));
});

test("model groups collapse independently with the keyboard", async () => {
  const user = userEvent.setup();
  renderInRouter(nav(), { session: { id: "editor-1", role: "editor" } });
  const pages = await screen.findByRole("button", { name: "Pages" });
  expect(pages).toHaveAttribute("aria-expanded", "true");
  pages.focus();
  await user.keyboard("{Enter}");
  expect(pages).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("list", { name: "Pages" })).not.toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Collections" })).toBeVisible();
  await user.keyboard(" ");
  expect(screen.getByRole("list", { name: "Pages" })).toBeVisible();
});

test("groups configured pages, collections with counts, library, and admin items by role", async () => {
  renderInRouter(nav(), { session: { displayName: "Ada Admin", id: "admin-1", role: "admin" } });
  const pages = await screen.findByRole("list", { name: "Pages" });
  expect(await within(pages).findByRole("link", { name: "home" })).toHaveAttribute(
    "href",
    "/content/home/home-1",
  );
  const collections = screen.getByRole("list", { name: "Collections" });
  expect(await within(collections).findByRole("link", { name: "posts, 1 entry" })).toHaveAttribute(
    "href",
    "/content/posts",
  );
  const library = screen.getByRole("list", { name: "Library" });
  expect(await within(library).findByRole("link", { name: "Trash, 0 entries" })).toBeVisible();
  expect(
    within(library)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href")),
  ).toEqual(["/media", "/trash", "/builds", "/schedule"]);
  const admin = screen.getByRole("list", { name: "Admin" });
  expect(
    within(admin)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Users", "Settings"]);
  expect(screen.getByRole("button", { name: /Ada Admin, Admin/ })).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("admin-1");

  document.body.replaceChildren();
  renderInRouter(nav(), { session: { id: "editor-1", role: "editor" } });
  await screen.findByRole("list", { name: "Pages" });
  expect(screen.queryByRole("list", { name: "Admin" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
});

test("marks the current collection on its entry routes", async () => {
  renderRoute("/content/posts/entry-1", staticSessionSource({ id: "editor-1", role: "editor" }));
  const aside = await screen.findByRole("complementary", { name: "Admin navigation" });
  expect(await within(aside).findByRole("link", { name: /^posts/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(within(aside).getByRole("link", { name: "Content" })).not.toHaveAttribute("aria-current");
});

test("a failed count or missing page draft keeps the item available and the route rendered", async () => {
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "editor-1", role: "editor" }),
    client({
      listEntries: async (modelKey) =>
        modelKey === "posts"
          ? Promise.reject(new AdminClientError({ message: "API unavailable" }))
          : entryList(),
    }),
  );
  expect(await screen.findByRole("heading", { name: "Edit posts" })).toBeInTheDocument();
  const aside = screen.getByRole("complementary", { name: "Admin navigation" });
  expect(await within(aside).findByRole("link", { name: "posts" })).toHaveAttribute(
    "href",
    "/admin/content/posts",
  );
  expect(within(aside).getByRole("link", { name: "home" })).toHaveAttribute(
    "href",
    "/admin/content#pages",
  );
});

test("lists globals in the Globals group with singleton links", async () => {
  const settings = {
    blocks: [],
    fields: {},
    key: "settings",
    kind: "global" as const,
    label: "Site settings",
    version: 1,
  };
  renderInRouter(nav(), {
    client: client({
      listEntries: async (modelKey) =>
        modelKey === "settings"
          ? entryList([
              { ...entry, id: "settings-1", modelKey: "settings", title: "Site settings" },
            ])
          : entryList(),
      listModels: async () => ({
        listQueryLimits: { maxSearchLength: 200, maxLikePatternBytes: null },
        items: [...models.items, settings],
      }),
    }),
    session: { id: "editor-1", role: "editor" },
  });
  const site = await screen.findByRole("list", { name: "Globals" });
  expect(await within(site).findByRole("link", { name: "Site settings" })).toHaveAttribute(
    "href",
    "/content/settings/settings-1",
  );
  expect(within(site).getByRole("link", { name: "Site settings" })).not.toHaveTextContent(/\d/);
  const groups = screen.getAllByRole("list").map((list) => list.getAttribute("aria-labelledby"));
  expect(groups.indexOf("nav-group-globals")).toBe(groups.indexOf("nav-group-collections") + 1);

  document.body.replaceChildren();
  renderInRouter(nav(), {
    client: client({
      listEntries: async () => entryList(),
      listModels: async () => ({
        listQueryLimits: { maxSearchLength: 200, maxLikePatternBytes: null },
        items: [settings],
      }),
    }),
    session: { id: "editor-1", role: "editor" },
  });
  const unsynced = await screen.findByRole("list", { name: "Globals" });
  expect(within(unsynced).getByRole("link", { name: "Site settings" })).toHaveAttribute(
    "href",
    "/content#globals",
  );
});
