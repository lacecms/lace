import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import {
  entry,
  entryList,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import { adminQueryKeys, AdminClientError, type AdminClient } from "../../../shared/api/index.js";
import type { MoveReview, MoveRow } from "../move-review.js";

const admin = staticSessionSource({ id: "manager", role: "admin" });
const editor = staticSessionSource({ id: "writer", role: "editor" });
const published = {
  ...entry,
  id: "launch",
  title: "Launch",
  draftRevision: 7,
  publishedAt: entry.updatedAt,
  publishedSnapshotId: "snapshot",
  status: "changed" as const,
};
const draftRow: MoveRow = {
  entryId: entry.id,
  title: entry.title,
  expectedRevision: entry.draftRevision,
  modelKey: entry.modelKey,
  publishedSnapshotId: null,
  typedReferences: { draftUseCount: 0, publishedBlockerCount: 0 },
  urlLinks: {
    draftUseCount: 0,
    publishedHiddenCount: 0,
    publishedVisibleCount: 0,
    receipt: "none",
  },
};
const draftReview: MoveReview = {
  action: "move",
  modelKey: "posts",
  reviewId: "review-one",
  expiresAt: "2030-01-01T10:15:00.000Z",
  total: 1,
  draftCount: 1,
  publishedCount: 0,
  rows: [draftRow],
};
const mixed: MoveReview = {
  ...draftReview,
  total: 2,
  publishedCount: 1,
  rows: [
    draftRow,
    {
      entryId: published.id,
      expectedRevision: published.draftRevision,
      title: published.title,
      modelKey: "posts",
      publishedSnapshotId: "snapshot",
      typedReferences: { draftUseCount: 2, publishedBlockerCount: 1, receipt: "refs" },
      urlLinks: {
        draftUseCount: 4,
        publishedHiddenCount: 3,
        publishedVisibleCount: 5,
        receipt: "links",
      },
    },
  ],
};

async function reviewAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("checkbox", { name: "Select all loaded entries" }));
  await user.click(screen.getByRole("button", { name: "Move to trash" }));
  return within(await screen.findByRole("dialog", { name: "Move selected entries to trash?" }));
}

test("editors select only loaded drafts, cancel without mutation and reset on query change", async () => {
  const user = userEvent.setup();
  const confirmTrashGroup = vi.fn();
  const deleteEntry = vi.fn();
  const reviewTrashGroup = vi.fn(async () => draftReview);
  renderRoute(
    "/content/posts",
    editor,
    stubClient({
      reviewTrashGroup,
      confirmTrashGroup,
      deleteEntry,
      listEntries: async (_key, cursor) =>
        cursor
          ? entryList([{ ...entry, id: "second", title: "Second" }])
          : entryList(
              [
                entry,
                published,
                { ...published, id: "other", title: "Other", status: "published" },
              ],
              "next",
            ),
    }),
  );
  const all = await screen.findByRole("checkbox", { name: "Select all loaded entries" });
  expect(screen.getByRole("checkbox", { name: "Select Launch" })).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Select Other" })).toBeDisabled();
  await user.click(all);
  expect(all).toBeChecked();
  expect(screen.getByText("1 selected · Limit 100")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Review publication" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Load more entries" }));
  expect(await screen.findByRole("checkbox", { name: "Select Second" })).not.toBeChecked();
  expect(all).toBePartiallyChecked();
  const opener = screen.getByRole("button", { name: "Move to trash" });
  await user.click(opener);
  const dialog = within(screen.getByRole("dialog"));
  expect(await dialog.findByText("First post")).toBeVisible();
  expect(reviewTrashGroup).toHaveBeenCalledExactlyOnceWith({
    action: "move",
    modelKey: "posts",
    selection: [{ entryId: entry.id, expectedRevision: 2 }],
  });
  expect(dialog.queryByText("Launch")).toBeNull();
  expect(dialog.getByRole("button", { name: "Move to trash" })).toBeEnabled();
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(opener).toHaveFocus());
  expect(confirmTrashGroup).not.toHaveBeenCalled();
  expect(deleteEntry).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /^Draft / }));
  await screen.findByText("0 selected · Limit 100");
  expect(screen.getByRole("checkbox", { name: "Select First post" })).not.toBeChecked();
});

test("one mixed review uses the publication selection and binds each consent to its own receipt", async () => {
  const user = userEvent.setup();
  const confirmTrashGroup = vi.fn(async () => ({ groupId: "accepted" }));
  const reviewTrashGroup = vi.fn(async () => mixed);
  const submitPublicationGroup = vi.fn();
  renderRoute(
    "/content/posts",
    admin,
    stubClient({
      reviewTrashGroup,
      confirmTrashGroup,
      submitPublicationGroup,
      loadTrashGroup: async (groupId) => ({
        ...(await stubClient().loadTrashGroup(groupId)),
        action: "move",
        total: 2,
        items: mixed.rows.map((row, ordinal) => ({ ...row, status: "pending", ordinal })),
      }),
      listEntries: async () => entryList([entry, published]),
    }),
  );
  const all = await screen.findByRole("checkbox", { name: "Select all loaded entries" });
  await user.click(all);
  expect(await screen.findByRole("button", { name: "Review publication" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Move to trash" }));
  const modal = screen.getByRole("dialog");
  expect(modal).toHaveAccessibleDescription(/posts · 2 selected.*latest saved draft/);
  const dialog = within(modal);
  expect(await dialog.findByText("1 draft only · 1 published")).toBeVisible();
  expect(modal).toHaveTextContent("First post · Revision 2");
  expect(modal).toHaveTextContent("Launch · Revision 7");
  expect(modal).toHaveTextContent(/next build.*published again/);
  expect(modal).toHaveTextContent("Published reference blockers: 1");
  expect(modal).toHaveTextContent("Hidden published links: 3");
  expect(modal).toHaveTextContent("Draft links: 4");
  expect(dialog.queryByRole("textbox")).toBeNull();
  const confirm = dialog.getByRole("button", { name: "Move to trash" });
  expect(confirm).toBeDisabled();
  await user.click(dialog.getByRole("checkbox", { name: /published links/ }));
  expect(confirm).toBeDisabled();
  expect(confirmTrashGroup).not.toHaveBeenCalled();
  await user.click(dialog.getByRole("checkbox", { name: /referring drafts/ }));
  await user.click(confirm);
  await screen.findByText(/Moving to trash/);
  expect(confirmTrashGroup).toHaveBeenCalledExactlyOnceWith(
    {
      reviewId: "review-one",
      confirmed: true,
      acknowledgments: [
        {
          entryId: "launch",
          draftReferences: { receipt: "refs", acknowledgeDraftReferences: true },
          publishedLinks: { receipt: "links", acknowledgePublishedLinks: true },
        },
      ],
    },
    expect.any(String),
  );
  expect(submitPublicationGroup).not.toHaveBeenCalled();
  expect(all).not.toBeChecked();
  await waitFor(() => expect(document.getElementById("model-title")).toHaveFocus());
});

test("failed impact details block confirmation, and changed evidence requires a fresh review", async () => {
  const user = userEvent.setup();
  const confirmTrashGroup = vi.fn();
  const linkImpact = vi
    .fn<AdminClient["linkImpact"]>()
    .mockRejectedValueOnce(new Error("Cannot read links"))
    .mockResolvedValue({
      mode: "sources",
      sources: [],
      receipt: "different",
      hasPublishedUsages: true,
    });
  renderRoute(
    "/content/posts",
    admin,
    stubClient({
      confirmTrashGroup,
      linkImpact,
      referenceImpact: async () => ({
        mode: "sources",
        sources: [],
        hasPublishedBlockers: true,
        hasDraftUsages: true,
      }),
      reviewTrashGroup: async () => mixed,
      listEntries: async () => entryList([entry, published]),
    }),
  );
  const dialog = await reviewAll(user);
  await user.click(await dialog.findByRole("checkbox", { name: /published links/ }));
  await user.click(dialog.getByRole("checkbox", { name: /referring drafts/ }));
  const confirm = dialog.getByRole("button", { name: "Move to trash" });
  expect(confirm).toBeEnabled();
  await user.click(dialog.getByRole("button", { name: "Show impact for Launch" }));
  await dialog.findByText("Cannot read links");
  expect(confirm).toBeDisabled();
  await user.click(dialog.getByRole("button", { name: "Retry impact" }));
  await dialog.findByText(/Impact changed/);
  expect(confirm).toBeDisabled();
  expect(confirmTrashGroup).not.toHaveBeenCalled();
});

test("a refreshed revision invalidates the open move confirmation", async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient();
  const confirmTrashGroup = vi.fn();
  let draftRevision = 2;
  renderRoute(
    "/content/posts",
    editor,
    stubClient({
      confirmTrashGroup,
      reviewTrashGroup: async () => draftReview,
      listEntries: async () => entryList([{ ...entry, draftRevision }]),
    }),
    { queryClient },
  );
  const dialog = await reviewAll(user);
  await dialog.findByText("First post");
  const confirm = dialog.getByRole("button", { name: "Move to trash" });
  expect(confirm).toBeEnabled();
  draftRevision++;
  await act(async () =>
    queryClient.invalidateQueries({ queryKey: adminQueryKeys.modelEntries("posts") }),
  );
  await dialog.findByText(/review the current entries again/);
  expect(confirm).toBeDisabled();
  expect(confirmTrashGroup).not.toHaveBeenCalled();
});

test("a rejected review does not admit work or silently substitute a newer draft", async () => {
  const user = userEvent.setup();
  const confirmTrashGroup = vi.fn();
  renderRoute(
    "/content/posts",
    editor,
    stubClient({
      confirmTrashGroup,
      reviewTrashGroup: async () => {
        throw new AdminClientError({ status: 409, message: "Selection changed." });
      },
    }),
  );
  const dialog = await reviewAll(user);
  await dialog.findByText("Selection changed.");
  expect(dialog.getByRole("button", { name: "Move to trash" })).toBeDisabled();
  expect(confirmTrashGroup).not.toHaveBeenCalled();
});
