import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { renderInRouter, stubClient } from "../../../app/testing/index.js";
import { adminQueryKeys } from "../../../shared/api/index.js";
import { TrashResults } from "./TrashResults.js";
import { beginTrashSubmission, finishTrashSubmission } from "../../../entities/content/index.js";
import { userEvent } from "@testing-library/user-event";
import { draftEntry } from "../../../app/testing/index.js";
import type { TrashGroupPageDto } from "@lacecms/contracts";

afterEach(() => sessionStorage.clear());
const failed = {
  entryId: "entry-1",
  title: "Old title",
  modelKey: "posts",
  expectedRevision: 1,
  ordinal: 1,
  status: "failed",
  reason: "CONTENT_REVISION_CONFLICT",
} as const;
const moved = {
  ...failed,
  entryId: "ok",
  ordinal: 0,
  title: "Other post",
  status: "moved",
  removedPublicVersion: 4,
} as const;
const completeGroup: TrashGroupPageDto = {
  groupId: "one",
  action: "move",
  closedAt: "2026-12-01T10:00:00.000Z",
  total: 2,
  completed: 2,
  items: [moved, failed],
  counts: { failed: 1, moved: 1, pending: 0, restored: 0, purged: 0, skipped: 0 },
  build: { targetVersion: 4, eventId: "build", coalesced: false },
};
function checkpoint() {
  const key = crypto.randomUUID();
  beginTrashSubmission("editor-1", key);
  finishTrashSubmission("editor-1", key, "one");
}

test("reports the server counts and refreshes the collection after committed moves", async () => {
  checkpoint();
  let complete = false;
  const { queryClient } = renderInRouter(<TrashResults modelKey="posts" />, {
    client: stubClient({
      loadTrashGroup: async (groupId) => ({
        action: "move",
        groupId,
        total: 2,
        completed: complete ? 2 : 0,
        counts: {
          pending: complete ? 0 : 2,
          moved: complete ? 1 : 0,
          restored: 0,
          purged: 0,
          skipped: 0,
          failed: complete ? 1 : 0,
        },
        closedAt: complete ? "2026-12-01T10:00:00.000Z" : null,
        build: null,
        items: complete ? [moved, failed] : [{ ...failed, status: "pending" }],
      }),
    }),
  });
  await screen.findByText("Moving to trash · 0 of 2 processed");
  const keys = [
    adminQueryKeys.entryOverview("posts"),
    adminQueryKeys.trash,
    adminQueryKeys.media,
    adminQueryKeys.references,
    adminQueryKeys.builds,
  ];
  for (const key of keys) queryClient.setQueryData(key, {});
  complete = true;
  await act(async () => queryClient.invalidateQueries({ queryKey: ["admin", "trash-group"] }));
  await screen.findByText("1 moved to trash · 1 failed");
  await waitFor(() => {
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

test("returning to a collection recovers only this account's moves, including off-screen failures and their build", async () => {
  const user = userEvent.setup();
  checkpoint();
  const loadTrashGroup = vi.fn(async () => completeGroup);
  const reviewTrashGroup = vi.fn(async () => ({
    action: "move" as const,
    modelKey: "posts",
    total: 1,
    draftCount: 1,
    publishedCount: 0,
    reviewId: "new-review",
    expiresAt: "2030-01-01T10:00:00.000Z",
    rows: [
      {
        entryId: failed.entryId,
        modelKey: "posts",
        title: draftEntry.draft.title,
        expectedRevision: 2,
        publishedSnapshotId: null,
        typedReferences: { publishedBlockerCount: 0, draftUseCount: 0 },
        urlLinks: {
          draftUseCount: 0,
          publishedVisibleCount: 0,
          publishedHiddenCount: 0,
          receipt: "new",
        },
      },
    ],
  }));
  const confirmTrashGroup = vi.fn(async () => ({ groupId: "two" }));
  const client = stubClient({ loadTrashGroup, reviewTrashGroup, confirmTrashGroup });
  renderInRouter(
    <>
      <p>Another account</p>
      <TrashResults />
    </>,
    { client, session: { id: "other", role: "admin" } },
  );
  await screen.findByText("Another account");
  expect(loadTrashGroup).not.toHaveBeenCalled();
  cleanup();
  renderInRouter(<TrashResults modelKey="posts" />, { client });
  await screen.findByText("1 moved to trash · 1 failed");
  expect(screen.getByText(/revision changed/i)).toBeVisible();
  expect(screen.getByRole("link", { name: "View builds" })).toBeVisible();
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Review failed moves" }));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByText("First post");
  expect(reviewTrashGroup).toHaveBeenCalledExactlyOnceWith({
    action: "move",
    modelKey: "posts",
    selection: [{ entryId: failed.entryId, expectedRevision: 2 }],
  });
  expect(confirmTrashGroup).not.toHaveBeenCalled();
  await user.click(dialog.getByRole("button", { name: "Move to trash" }));
  expect(confirmTrashGroup).toHaveBeenCalledExactlyOnceWith(
    { reviewId: "new-review", confirmed: true },
    expect.any(String),
  );
});

test("empty results page through failures and retry as selected purge, with a new typed challenge", async () => {
  const user = userEvent.setup();
  checkpoint();
  const reviewTrashGroup = vi.fn(async () => ({
    action: "purge" as const,
    total: 1,
    reviewId: "new",
    expiresAt: "2030-01-01T10:00:00.000Z",
    rows: [failed],
  }));
  const confirmTrashGroup = vi.fn();
  const result: TrashGroupPageDto = {
    ...completeGroup,
    action: "empty",
    build: null,
    counts: { ...completeGroup.counts, moved: 0, skipped: 1 },
  };
  renderInRouter(<TrashResults />, {
    session: { id: "editor-1", role: "admin" },
    client: stubClient({
      loadTrashGroup: async (_, cursor) =>
        cursor ? { ...result, items: [failed] } : { ...result, items: [], nextCursor: "next" },
      reviewTrashGroup,
      confirmTrashGroup,
    }),
  });
  await user.click(await screen.findByRole("button", { name: "Load more results" }));
  await user.click(await screen.findByRole("button", { name: "Review failed deletions" }));
  const modal = within(await screen.findByRole("dialog"));
  expect(reviewTrashGroup).toHaveBeenCalledExactlyOnceWith({
    action: "purge",
    selection: [{ entryId: failed.entryId, expectedRevision: 1 }],
  });
  expect(modal.getByRole("textbox")).toHaveValue("");
  const confirm = modal.getByRole("button", { name: "Delete selected permanently" });
  expect(confirm).toBeDisabled();
  await user.type(modal.getByRole("textbox"), "DELETE");
  expect(confirm).toBeEnabled();
  expect(confirmTrashGroup).not.toHaveBeenCalled();
});
