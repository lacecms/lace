import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  logOut,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import { AdminClientError, type AdminClient } from "../../../shared/api/index.js";

const editor = staticSessionSource({ id: "writer", role: "editor" });
const admin = staticSessionSource({ id: "owner", role: "admin" });
const now = "2026-12-10T00:00:00.000Z";
const row = {
  entryId: "a",
  modelKey: "posts",
  modelLabel: "Posts",
  title: "Saved story",
  revision: 5,
  deletedBy: { id: "x", displayName: "Ada" },
  deletedAt: now,
  purgeAt: null,
};
const second = {
  ...row,
  entryId: "b",
  modelKey: "authors",
  modelLabel: "Authors",
  title: "Other draft",
};
const reviewed = [row, second].map(({ entryId, title, modelKey, revision }) => ({
  entryId,
  title,
  modelKey,
  expectedRevision: revision,
}));
const listTrash: AdminClient["listTrash"] = async (query) => ({
  now,
  total: 70,
  cleanup: "enabled",
  items: query?.cursor ? [second] : [row],
  nextCursor: query?.cursor ? undefined : "more",
});
const review = { reviewId: "check", expiresAt: "2030-01-01T10:00:00.000Z" };
afterEach(() => sessionStorage.clear());

test("a writer selects loaded rows across collections, cancels and restores without typing, then recovers a lost receipt", async () => {
  const user = userEvent.setup();
  const confirmTrashGroup = vi
    .fn<AdminClient["confirmTrashGroup"]>()
    .mockRejectedValue(new Error("Lost response"));
  const recoverTrashGroup = vi.fn(async () => ({ groupId: "recovered" }));
  const reviewTrashGroup = vi.fn<AdminClient["reviewTrashGroup"]>(async () => ({
    ...review,
    action: "restore",
    rows: reviewed,
    total: 2,
  }));
  const loadTrashGroup = vi.fn<AdminClient["loadTrashGroup"]>(async (groupId) => ({
    action: "restore",
    groupId,
    total: 2,
    completed: 2,
    closedAt: now,
    build: null,
    counts: { pending: 0, restored: 1, failed: 1, purged: 0, skipped: 0, moved: 0 },
    items: [
      {
        ...reviewed[0]!,
        ordinal: 0,
        status: "restored",
        warnings: [
          { path: "/fields/author", targetId: "private", reason: "unavailable-reference" },
        ],
      },
      { ...reviewed[1]!, ordinal: 1, status: "failed", reason: "CONTENT_INVALID_STATE" },
    ],
  }));
  const client = stubClient({
    listTrash,
    reviewTrashGroup,
    confirmTrashGroup,
    recoverTrashGroup,
    loadTrashGroup,
  });
  renderRoute("/trash", editor, client);
  const all = await screen.findByRole("checkbox", { name: "Select all loaded entries" });
  await user.click(all);
  await user.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByRole("checkbox", { name: "Select Other draft" })).not.toBeChecked();
  expect(all).toBePartiallyChecked();
  await user.click(all);
  expect(screen.queryByRole("button", { name: /Empty trash|Delete selected/ })).toBeNull();
  const trigger = screen.getByRole("button", { name: "Restore selected" });
  await user.click(trigger);
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.queryByRole("textbox")).toBeNull();
  expect(dialog.getByText("Saved story")).toBeVisible();
  expect(dialog.getByText("Other draft")).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(confirmTrashGroup).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(
    within(await screen.findByRole("dialog")).getByRole("button", { name: "Restore selected" }),
  );
  await screen.findByText("1 restored as drafts · 1 failed");
  expect(reviewTrashGroup).toHaveBeenLastCalledWith({
    action: "restore",
    selection: [
      { entryId: "a", expectedRevision: 5 },
      { entryId: "b", expectedRevision: 5 },
    ],
  });
  const key = confirmTrashGroup.mock.calls[0]![1];
  expect(confirmTrashGroup).toHaveBeenCalledExactlyOnceWith(
    { reviewId: "check", confirmed: true },
    key,
  );
  expect(recoverTrashGroup).toHaveBeenCalledExactlyOnceWith(key);
  expect(JSON.stringify(sessionStorage)).not.toMatch(/Saved story|Other draft|private/);
  expect(all).not.toBeChecked();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Trash" })).toHaveFocus());
  cleanup();
  let signedIn = true;
  renderRoute(
    "/trash?modelKey=posts",
    {
      get: async () => (signedIn ? editor.get() : null),
      invalidate: () => {
        signedIn = false;
      },
    },
    client,
  );
  expect(await screen.findByText(/Unavailable references at .*author/)).toBeVisible();
  expect(screen.getByRole("checkbox", { name: /Include Other draft/ })).toBeChecked();
  expect(loadTrashGroup).toHaveBeenCalledTimes(2);
  expect(recoverTrashGroup).toHaveBeenCalledTimes(1);
  await logOut(user);
  await screen.findByRole("heading", { name: "Sign in" });
  expect(JSON.stringify(sessionStorage)).not.toContain(key);
});

test.each(["empty", "purge"] as const)(
  "%s requires exact DELETE and keeps its reviewed scope under filters",
  async (action) => {
    const user = userEvent.setup();
    const reviewTrashGroup = vi.fn<AdminClient["reviewTrashGroup"]>(async () =>
      action === "empty"
        ? { ...review, action, total: 70 }
        : { ...review, action, total: 1, rows: [reviewed[0]!] },
    );
    const confirmTrashGroup = vi.fn(async () => ({ groupId: "accepted" }));
    renderRoute(
      "/trash?modelKey=posts",
      admin,
      stubClient({ listTrash, reviewTrashGroup, confirmTrashGroup }),
    );
    await user.click(await screen.findByRole("checkbox", { name: "Select Saved story" }));
    const label = action === "empty" ? "Empty trash" : "Delete selected permanently";
    await user.click(screen.getByRole("button", { name: label }));
    const modal = await screen.findByRole("dialog");
    expect(modal).toHaveAccessibleDescription(
      action === "empty"
        ? /all 70 entries.*across all collections.*regardless of filters.*cannot undo/
        : /1 entry.*cannot undo/,
    );
    expect(reviewTrashGroup).toHaveBeenCalledExactlyOnceWith(
      action === "empty"
        ? { action }
        : { action, selection: [{ entryId: "a", expectedRevision: 5 }] },
    );
    const dialog = within(modal);
    const submit = dialog.getByRole("button", { name: label });
    const input = dialog.getByRole("textbox");
    await user.type(input, "delete");
    expect(submit).toBeDisabled();
    await user.clear(input);
    await user.type(input, "DELETE");
    await user.click(submit);
    expect(confirmTrashGroup).toHaveBeenCalledExactlyOnceWith(
      { reviewId: "check", confirmed: true, confirmation: "DELETE" },
      expect.any(String),
    );
    expect(JSON.stringify(sessionStorage)).not.toContain("DELETE");
  },
);

test("changing filters clears selection, a stale empty review cannot be reused", async () => {
  const user = userEvent.setup();
  const confirmTrashGroup = vi
    .fn()
    .mockRejectedValue(new AdminClientError({ status: 409, message: "Membership changed." }));
  renderRoute(
    "/trash",
    admin,
    stubClient({
      listTrash,
      confirmTrashGroup,
      reviewTrashGroup: async () => ({ ...review, action: "empty", total: 70 }),
    }),
  );
  await user.click(await screen.findByRole("checkbox", { name: "Select Saved story" }));
  await user.selectOptions(screen.getByRole("combobox"), "posts");
  expect(await screen.findByText("0 selected · Limit 100")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Empty trash" }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByRole("textbox"), "DELETE");
  const submit = dialog.getByRole("button", { name: "Empty trash" });
  await user.click(submit);
  await dialog.findByText(/Cancel and review/);
  expect(submit).toBeDisabled();
  expect(sessionStorage.length).toBe(0);
});
