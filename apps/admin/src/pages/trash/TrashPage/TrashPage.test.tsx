import type { TrashListPageDto } from "@lacecms/contracts";
import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import {
  logOut,
  renderRoute,
  sessionFor,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import type { AdminSession } from "../../../entities/session/index.js";
import { AdminClientError, adminQueryKeys, type AdminClient } from "../../../shared/api/index.js";

const writer = staticSessionSource({ id: "writer", role: "editor" });
const now = "2026-09-01T10:00:00.000Z";
const row = {
  entryId: "inactive-1",
  title: "Saved story",
  revision: 5,
  modelKey: "posts",
  modelLabel: "Posts",
  deletedAt: "2026-08-31T10:00:00.000Z",
  deletedBy: { id: "private-actor", displayName: "Ada" },
  purgeAt: "2026-09-04T10:00:00.000Z",
};
const page: TrashListPageDto = { items: [row], cleanup: "enabled", total: 1, now };

test("a viewer opening Trash after logout cannot read the previous writer's list or count", async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient();
  let current: AdminSession | null = await writer.get();
  const listTrash = vi.fn(async () => page);
  const router = renderRoute(
    "/trash",
    { get: async () => current, invalidate: () => undefined },
    stubClient({
      listTrash,
      signOut: async () => {
        current = null;
      },
    }),
    { queryClient },
  );
  expect(await screen.findByText(row.title)).toBeVisible();
  expect(await screen.findByRole("link", { name: "Trash, 1 entry" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await logOut(user);
  await screen.findByRole("heading", { name: "Sign in" });
  expect(queryClient.getQueriesData({ queryKey: adminQueryKeys.trash })).toEqual([]);
  listTrash.mockClear();
  current = sessionFor({ id: "viewer", role: "viewer" });
  await act(async () => {
    await router.navigate({ to: "/trash" });
  });
  expect(await screen.findByRole("heading", { name: "Access denied" })).toBeVisible();
  expect(screen.queryByRole("link", { name: /Trash/ })).not.toBeInTheDocument();
  expect(screen.queryByText(row.title)).not.toBeInTheDocument();
  expect(listTrash).not.toHaveBeenCalled();
});

test("permissions guard the route even for an admin and anonymous visitors must sign in", async () => {
  const listTrash = vi.fn(async () => page);
  renderRoute(
    "/trash",
    staticSessionSource({ id: "restricted", role: "admin", permissions: ["content:read"] }),
    stubClient({ listTrash }),
  );
  await screen.findByRole("heading", { name: "Access denied" });
  expect(screen.queryByRole("link", { name: /Trash/ })).not.toBeInTheDocument();
  const router = renderRoute("/trash", staticSessionSource(null), stubClient({ listTrash }));
  await screen.findByRole("heading", { name: "Sign in" });
  expect(router.state.location.search).toEqual({ redirect: "/trash" });
  expect(listTrash).not.toHaveBeenCalled();
});

test("server deadlines distinguish three days, urgent, due and indefinite retention while paused", async () => {
  const loadEntry = vi.fn(stubClient().loadEntry);
  const items = [
    row,
    { ...row, entryId: "urgent", title: "Urgent", purgeAt: "2026-09-04T09:59:59.999Z" },
    { ...row, entryId: "soon", title: "Soon", purgeAt: "2026-09-01T10:00:00.001Z" },
    { ...row, entryId: "due", title: "Due", purgeAt: now },
    { ...row, entryId: "old", title: "Old", purgeAt: "2026-09-01T09:59:00.000Z" },
    { ...row, entryId: "forever", title: "Forever", purgeAt: null },
  ];
  renderRoute(
    "/trash",
    writer,
    stubClient({
      loadEntry,
      listTrash: async () => ({ ...page, items, total: items.length, cleanup: "paused" }),
    }),
  );
  const list = within(await screen.findByRole("list", { name: "Entries in Trash" }));
  expect(screen.getByText("Automatic cleanup is paused.")).toBeVisible();
  expect(list.getByText("3 days left").tagName).toBe("SPAN");
  expect(list.getByText("71 hours left").tagName).toBe("STRONG");
  expect(list.getByText("Less than an hour left")).toBeVisible();
  expect(list.getAllByText("Due for cleanup")).toHaveLength(2);
  expect(list.getByText("No deadline")).toBeVisible();
  const first = list.getAllByRole("listitem")[0]!;
  expect(first).toHaveTextContent("Saved story");
  expect(first).toHaveTextContent("Posts");
  expect(first).toHaveTextContent("Moved by Ada");
  expect(first.querySelector("time")).toHaveAttribute("datetime", row.deletedAt);
  expect(first).not.toHaveTextContent("private-actor");
  expect(list.queryByRole("link")).not.toBeInTheDocument();
  await userEvent.click(list.getByText(row.title));
  expect(loadEntry).not.toHaveBeenCalled();
});

test("collection and literal title filters reset pages, preserve site count and clear no matches", async () => {
  const user = userEvent.setup();
  const listTrash = vi.fn<AdminClient["listTrash"]>(async (query) => {
    const next = query?.cursor === "opaque+/=";
    const match = query?.modelKey === "posts" && query.q === "%_";
    if (match)
      return {
        ...page,
        total: 80,
        items: [
          { ...row, title: next ? "Older %_" : "Newest %_", entryId: next ? "older" : "newest" },
        ],
        nextCursor: next ? undefined : "opaque+/=",
      };
    return { ...page, total: 80, items: query?.q ? [] : [row] };
  });
  const router = renderRoute("/trash", writer, stubClient({ listTrash }));
  const search = await screen.findByRole("searchbox", { name: "Search Trash by title" });
  await screen.findByText(row.title);
  await user.selectOptions(screen.getByRole("combobox", { name: "Filter by collection" }), "posts");
  await user.type(search, "%_");
  await screen.findByText("Newest %_");
  await user.click(screen.getByRole("button", { name: "Load more" }));
  await screen.findByText("Older %_");
  expect(screen.getByText("2 shown · 80 in Trash")).toBeVisible();
  expect(listTrash).toHaveBeenLastCalledWith({ q: "%_", modelKey: "posts", cursor: "opaque+/=" });
  expect(router.state.location.search).toEqual({ q: "%_", modelKey: "posts" });
  expect(screen.getByRole("link", { name: "Trash, 80 entries" })).toBeVisible();
  await user.type(search, "x");
  await screen.findByText("No matching entries");
  expect(screen.queryByText("Older %_")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText(row.title)).toBeVisible();
  expect(search).toHaveFocus();
  expect(screen.getByRole("combobox")).toHaveValue("");
});

test("loading, read failure, retry and empty state do not imply successful reads early", async () => {
  const pending = Promise.withResolvers<TrashListPageDto>();
  const listTrash = vi.fn(stubClient().listTrash).mockReturnValueOnce(pending.promise);
  renderRoute("/trash", writer, stubClient({ listTrash }));
  expect(await screen.findByRole("status", { name: "Loading Trash" })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  pending.reject(new AdminClientError({ message: "Try later", requestId: "req-42" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("req-42");
  expect(screen.queryByText("Trash is empty")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Trash is empty")).toBeVisible();
  expect(await screen.findByRole("link", { name: "Trash, 0 entries" })).toBeVisible();
});

test("invalid cursors keep rows and restart from the first page, and a return refreshes the total", async () => {
  const user = userEvent.setup();
  let total = 15;
  const listTrash = vi.fn<AdminClient["listTrash"]>(async (query) => {
    if (query?.cursor)
      throw new AdminClientError({
        status: 422,
        code: "VALIDATION_FAILED",
        message: "Expired",
        issues: [{ path: "/cursor", code: "invalid_value", message: "Expired" }],
      });
    return { ...page, total, nextCursor: "bad" };
  });
  renderRoute("/trash", writer, stubClient({ listTrash }));
  await user.click(await screen.findByRole("button", { name: "Load more" }));
  const restart = await screen.findByRole("button", { name: "Restart list" });
  expect(screen.getByText(row.title)).toBeVisible();
  await user.click(restart);
  await waitFor(() =>
    expect(listTrash).toHaveBeenLastCalledWith({
      cursor: undefined,
      q: undefined,
      modelKey: undefined,
    }),
  );
  await user.click(screen.getByRole("link", { name: "Content" }));
  await screen.findByRole("heading", { name: "Content" });
  total = 20;
  await user.click(screen.getByRole("link", { name: "Trash, 15 entries" }));
  expect(await screen.findByRole("link", { name: "Trash, 20 entries" })).toBeVisible();
});

test("a writer restores immediately, sees unresolved paths and opens the returned draft", async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient();
  const keys = [
    adminQueryKeys.mediaDetail("cover"),
    adminQueryKeys.referenceStatuses,
    adminQueryKeys.previewStatus(row.entryId),
    adminQueryKeys.modelEntries("posts"),
    adminQueryKeys.builds,
  ];
  for (const key of keys) queryClient.setQueryData(key, {});
  queryClient.setQueryData(adminQueryKeys.entry(row.entryId), {});
  const pending = Promise.withResolvers<Awaited<ReturnType<AdminClient["restoreTrashEntry"]>>>();
  let restored = false;
  const restoreTrashEntry = vi.fn(async () => {
    const result = await pending.promise;
    restored = true;
    return result;
  });
  const result = await stubClient().restoreTrashEntry(row.entryId, row.revision);
  const entry = {
    ...result.entry,
    id: row.entryId,
    draft: { ...result.entry.draft, entryId: row.entryId, title: row.title },
  };
  const publishEntry = vi.fn();
  const loadEntry = vi.fn(async () => entry);
  const router = renderRoute(
    "/trash",
    writer,
    stubClient({
      listTrash: async () => (restored ? { ...page, items: [], total: 0 } : page),
      restoreTrashEntry,
      loadEntry,
      publishEntry,
    }),
    { queryClient },
  );
  const restore = await screen.findByRole("button", { name: /Restore “Saved story”/ });
  expect(screen.queryByRole("button", { name: /Delete permanently/ })).toBeNull();
  restore.focus();
  await user.keyboard("{Enter}");
  expect(restoreTrashEntry).toHaveBeenCalledExactlyOnceWith(row.entryId, row.revision);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(restore).toBeDisabled();
  pending.resolve({
    entry,
    warnings: [{ path: "/fields/author", reason: "unavailable-reference", targetId: "private-id" }],
  });
  expect(await screen.findByText("Trash is empty")).toBeVisible();
  expect(await screen.findByText(/Unavailable references at .*author/)).toBeVisible();
  expect(document.body).not.toHaveTextContent("private-id");
  expect(screen.getByRole("heading", { name: "Trash" })).toHaveFocus();
  expect(await screen.findByRole("link", { name: "Trash, 0 entries" })).toBeVisible();
  for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryData(adminQueryKeys.entry(row.entryId))).toBeUndefined();
  expect(loadEntry).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Open entry" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/content/posts/inactive-1"));
  expect(await screen.findByRole("textbox", { name: "Title" })).toHaveValue(row.title);
  expect(publishEntry).not.toHaveBeenCalled();
});

test("a stale restore refreshes the list without retrying the newer deletion", async () => {
  const user = userEvent.setup();
  const restoreTrashEntry = vi
    .fn()
    .mockRejectedValue(new AdminClientError({ status: 409, message: "Revision changed." }));
  const listTrash = vi
    .fn<AdminClient["listTrash"]>()
    .mockResolvedValueOnce(page)
    .mockResolvedValue({ ...page, items: [{ ...row, title: "New deletion", revision: 7 }] });
  renderRoute("/trash", writer, stubClient({ listTrash, restoreTrashEntry }));
  await user.click(await screen.findByRole("button", { name: /Restore “Saved/ }));
  expect(await screen.findByText(/Could not restore the draft.*Revision changed/)).toBeVisible();
  expect(await screen.findByText("New deletion")).toBeVisible();
  expect(restoreTrashEntry).toHaveBeenCalledExactlyOnceWith(row.entryId, 5);
  expect(screen.queryByRole("button", { name: "Open entry" })).toBeNull();
});

test("stale purge discards consent, then a fresh confirmation removes only the reviewed revision", async () => {
  const user = userEvent.setup();
  let revision = 5;
  const purgeTrashEntry = vi.fn(async () => {
    if (revision === 5) {
      revision = 7;
      throw new AdminClientError({ status: 409, message: "Stale" });
    }
    revision = 0;
  });
  renderRoute(
    "/trash",
    staticSessionSource({ id: "owner", role: "admin" }),
    stubClient({
      listTrash: async () => ({
        ...page,
        total: revision ? 1 : 0,
        items: revision ? [{ ...row, revision }] : [],
      }),
      purgeTrashEntry,
    }),
  );
  async function confirm() {
    await user.click(await screen.findByRole("button", { name: /Delete permanently “Saved/ }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("textbox")).toHaveValue("");
    await user.type(dialog.getByRole("textbox"), row.title);
    await user.click(dialog.getByRole("button", { name: "Delete permanently" }));
  }
  await confirm();
  expect(await screen.findByText(/changed or left Trash/)).toBeVisible();
  expect(purgeTrashEntry).toHaveBeenCalledExactlyOnceWith(row.entryId, 5, row.title);
  await confirm();
  expect(await screen.findByText("Trash is empty")).toBeVisible();
  expect(purgeTrashEntry).toHaveBeenNthCalledWith(2, row.entryId, 7, row.title);
  expect(await screen.findByRole("link", { name: "Trash, 0 entries" })).toBeVisible();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Trash" })).toHaveFocus());
});

test("an older sidebar response cannot overwrite the total from the open list", async () => {
  const pending = Promise.withResolvers<TrashListPageDto>();
  const queryClient = new QueryClient();
  const listTrash = vi.fn<AdminClient["listTrash"]>(async (query) =>
    query?.limit === 1 ? pending.promise : page,
  );
  renderRoute("/content", writer, stubClient({ listTrash }), { queryClient });
  await userEvent.click(await screen.findByRole("link", { name: "Trash" }));
  expect(listTrash).toHaveBeenCalledWith({ limit: 1 });
  await screen.findByRole("link", { name: "Trash, 1 entry" });
  await act(async () => {
    pending.resolve({ ...page, total: 15 });
    await pending.promise;
  });
  expect(queryClient.getQueryData(adminQueryKeys.trashCount("writer"))).toBe(1);
});
