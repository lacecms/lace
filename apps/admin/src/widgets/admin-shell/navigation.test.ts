import { expect, test } from "vitest";
import { sessionFor } from "../../app/testing/index.js";
import { breadcrumbsFor, navigationGroups } from "./navigation.js";

const models = [
  { key: "home", kind: "page" as const, label: "Home" },
  { key: "posts", kind: "collection" as const },
  { key: "settings", kind: "global" as const, label: "Site settings" },
];

const labels = (groups: ReturnType<typeof navigationGroups>) =>
  groups.map((group) => [group.label, group.items.map((item) => item.label)]);

test("model links retain their relative declaration order", () => {
  const items = [
    { key: "z", kind: "page" as const },
    { key: "b", kind: "collection" as const },
    { key: "a", kind: "page" as const },
    { key: "a-collection", kind: "collection" as const },
  ];
  expect(labels(navigationGroups(sessionFor({ id: "editor", role: "editor" }), items))).toEqual([
    ["Pages", ["z", "a"]],
    ["Collections", ["b", "a-collection"]],
    ["Library", ["Media", "Trash", "Builds", "Schedule"]],
  ]);
});

test("navigation groups follow configured models and the role matrix", () => {
  expect(labels(navigationGroups(sessionFor({ id: "user-1", role: "admin" }), models))).toEqual([
    ["Pages", ["Home"]],
    ["Collections", ["posts"]],
    ["Globals", ["Site settings"]],
    ["Library", ["Media", "Trash", "Builds", "Schedule"]],
    ["Admin", ["Users", "Settings"]],
  ]);
  for (const role of ["editor", "viewer"] as const)
    expect(labels(navigationGroups(sessionFor({ id: "user-1", role: role }), models))).toEqual([
      ["Pages", ["Home"]],
      ["Collections", ["posts"]],
      ["Globals", ["Site settings"]],
      [
        "Library",
        role === "viewer"
          ? ["Media", "Builds", "Schedule"]
          : ["Media", "Trash", "Builds", "Schedule"],
      ],
    ]);
  expect(
    labels(navigationGroups(sessionFor({ id: "user-1", role: "editor" }), models.slice(0, 2))),
  ).toEqual([
    ["Pages", ["Home"]],
    ["Collections", ["posts"]],
    ["Library", ["Media", "Trash", "Builds", "Schedule"]],
  ]);
  expect(labels(navigationGroups(sessionFor({ id: "user-1", role: "editor" })))).toEqual([
    ["Library", ["Media", "Trash", "Builds", "Schedule"]],
  ]);
});

test("each administrative item follows its own permission", () => {
  const groups = (permissions: NonNullable<Parameters<typeof sessionFor>[0]["permissions"]>) =>
    labels(navigationGroups(sessionFor({ id: "u", permissions, role: "viewer" })));
  expect(groups(["content:read", "settings:manage"])).toEqual([
    ["Library", ["Media", "Builds", "Schedule"]],
    ["Admin", ["Settings"]],
  ]);
  expect(groups(["content:read", "users:manage"])).toEqual([
    ["Library", ["Media", "Builds", "Schedule"]],
    ["Admin", ["Users"]],
  ]);
  expect(groups([])).toEqual([]);
});

test("breadcrumbs locate each screen without entry identifiers", () => {
  expect(breadcrumbsFor({ params: {}, routeId: "/_protected/content" })).toEqual([]);
  expect(breadcrumbsFor({ params: {}, routeId: "/_protected/account" })).toEqual([
    { label: "Account" },
  ]);
  expect(breadcrumbsFor({ params: {}, routeId: "/_protected/settings" })).toEqual([
    { label: "Settings" },
  ]);
  expect(breadcrumbsFor({ params: { _splat: "nope" }, routeId: "/_protected/$" })).toEqual([
    { label: "Page not found" },
  ]);
  expect(
    breadcrumbsFor({
      models,
      params: { modelKey: "posts" },
      routeId: "/_protected/content/$modelKey",
    }),
  ).toEqual([{ label: "Content", to: "/content" }, { label: "posts" }]);
  const entryRoute = "/_protected/content/$modelKey/$entryId";
  expect(
    breadcrumbsFor({
      entryTitle: "First post",
      models,
      params: { entryId: "entry-1", modelKey: "posts" },
      routeId: entryRoute,
    }),
  ).toEqual([
    { label: "Content", to: "/content" },
    { label: "posts", params: { modelKey: "posts" }, to: "/content/$modelKey" },
    { label: "First post" },
  ]);
  const loading = breadcrumbsFor({
    params: { entryId: "entry-1", modelKey: "posts" },
    routeId: entryRoute,
  });
  expect(loading.at(-1)).toEqual({ label: "Entry" });
  expect(JSON.stringify(loading)).not.toContain("entry-1");
  expect(
    breadcrumbsFor({
      entryTitle: "Home",
      models,
      params: { entryId: "home-1", modelKey: "home" },
      routeId: entryRoute,
    }),
  ).toEqual([{ label: "Content", to: "/content" }, { label: "Home" }]);
  expect(
    breadcrumbsFor({
      entryTitle: "Site settings",
      models,
      params: { entryId: "settings-1", modelKey: "settings" },
      routeId: entryRoute,
    }),
  ).toEqual([{ label: "Content", to: "/content" }, { label: "Site settings" }]);
  expect(breadcrumbsFor({ params: {}, routeId: "__root__" })).toEqual([]);
});
