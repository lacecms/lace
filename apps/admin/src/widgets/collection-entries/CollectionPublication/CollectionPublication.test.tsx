import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  entry,
  entryList,
  draftEntry,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";

afterEach(() => localStorage.clear());
const admin = staticSessionSource({ id: "publisher", role: "admin" });
const second = { ...entry, id: "second", title: "Second post", draftRevision: 4 };
test.each([true, false])("reviews only checked saved revisions (routed=%s)", async (routed) => {
  const user = userEvent.setup();
  const submitPublicationGroup = vi.fn(async () => ({ groupId: "group-one" }));
  const model = {
    key: "posts",
    kind: "collection" as const,
    version: 1,
    fields: {},
    blocks: [],
    ...(routed && { route: "/posts/:slug" }),
  };
  renderRoute(
    "/content/posts",
    admin,
    stubClient({
      listModels: async () => ({
        listQueryLimits: { maxSearchLength: 200, maxLikePatternBytes: null },
        items: [model],
      }),
      listEntries: async (_key, cursor) =>
        cursor ? entryList([second]) : entryList([entry], "next"),
      loadPublicationGroupConfig: async () => ({ available: true, selectionLimit: 1 }),
      submitPublicationGroup,
    }),
  );
  const all = await screen.findByRole("checkbox", { name: "Select all loaded entries" });
  all.focus();
  await user.keyboard(" ");
  expect(await screen.findByText("1 selected · Limit 1")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Load more entries" }));
  expect(await screen.findByRole("checkbox", { name: "Select Second post" })).not.toBeChecked();
  expect(all).toBePartiallyChecked();
  await user.click(all);
  const review = screen.getByRole("button", { name: "Review publication" });
  expect(review).toBeDisabled();
  expect(screen.getByText("2 selected · Limit 1")).toBeVisible();
  await user.click(screen.getByRole("checkbox", { name: "Select First post" }));
  await user.click(review);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Second post · Revision 4")).toBeVisible();
  expect(dialog.queryByText("First post", { exact: false })).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(submitPublicationGroup).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /^Draft /u }));
  await waitFor(() => expect(screen.getByText("0 selected · Limit 1")).toBeVisible());
  await user.click(screen.getByRole("checkbox", { name: "Select First post" }));
  await user.click(screen.getByRole("button", { name: "Review publication" }));
  await user.click(screen.getByRole("button", { name: "Confirm publication" }));
  expect(submitPublicationGroup).toHaveBeenCalledWith(
    "posts",
    { selection: [{ entryId: entry.id, revision: 2 }] },
    expect.any(String),
  );
});
test.each(["editor", "viewer", "unavailable"] as const)(
  "keeps publication unavailable for %s and offers moves only to writers",
  async (mode) => {
    const config = vi.fn(async () => ({ available: false, selectionLimit: 100 }));
    renderRoute(
      "/content/posts",
      mode === "unavailable" ? admin : staticSessionSource({ id: mode, role: mode }),
      stubClient({
        listEntries: async () => entryList([entry]),
        loadPublicationGroupConfig: config,
      }),
    );
    await screen.findByRole("table");
    if (mode === "unavailable") await screen.findByText(/Bulk publication is unavailable/u);
    else expect(config).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Review publication" })).toBeNull();
    if (mode === "viewer") {
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(screen.queryByRole("button", { name: "Move to trash" })).toBeNull();
    } else {
      await userEvent.setup().click(screen.getByRole("checkbox", { name: "Select First post" }));
      expect(screen.getByRole("button", { name: "Move to trash" })).toBeEnabled();
    }
  },
);

test("reopens all recorded outcomes, including hidden failures, and confirms only a fresh revision", async () => {
  const user = userEvent.setup();
  const item = {
    entryId: entry.id,
    label: entry.title,
    ordinal: 0,
    revision: 2,
    state: "published" as const,
    reason: null,
    blocker: null,
    fieldPath: null,
  };
  const complete = {
    groupId: "finished",
    counts: { published: 1, current: 1, failed: 2, pending: 0 },
    closedAt: "2026-11-28T10:00:00.000Z",
    receipt: { eventId: "event", targetVersion: 9, coalesced: true },
  };
  const loadPublicationGroup = vi.fn(async (_model: string, id: string, after?: string) =>
    id === "retry"
      ? { ...complete, groupId: id, items: [], nextCursor: undefined }
      : after
        ? {
            ...complete,
            items: [
              {
                ...item,
                entryId: "gone",
                label: "Removed draft",
                ordinal: 2,
                state: "failed" as const,
                reason: "ENTRY_MISSING",
              },
              {
                ...item,
                entryId: "hidden",
                label: "Hidden draft",
                ordinal: 3,
                state: "failed" as const,
                reason: "CONTENT_REVISION_CONFLICT",
                fieldPath: "/fields/name",
              },
            ],
          }
        : {
            ...complete,
            items: [
              item,
              {
                ...item,
                entryId: "second",
                label: "Second post",
                ordinal: 1,
                state: "current" as const,
              },
            ],
            nextCursor: "1",
          },
  );
  const loadEntry = vi.fn(async () => ({
    ...draftEntry,
    draft: { ...draftEntry.draft, title: "Corrected draft", revision: 7 },
  }));
  const submitPublicationGroup = vi.fn(async () => ({ groupId: "retry" }));
  renderRoute(
    "/content/posts?group=finished",
    admin,
    stubClient({
      listEntries: async () => entryList([entry, second]),
      loadPublicationGroup,
      loadEntry,
      submitPublicationGroup,
    }),
  );
  const results = within(await screen.findByRole("region", { name: "Publication results" }));
  expect(results.getByText("1 published · 1 already current · 2 failed · 0 pending")).toBeVisible();
  expect(results.getByText("/fields/name")).toBeVisible();
  expect(results.getByRole("checkbox", { name: "Include Hidden draft in review" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Select First post" })).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Select Second post" })).not.toBeChecked();
  expect(results.getByText(/Build for version 9/u)).toBeVisible();
  expect(loadPublicationGroup).toHaveBeenCalledWith("posts", "finished", "1", 20);
  await user.click(results.getByRole("checkbox", { name: "Include Removed draft in review" }));
  await user.click(screen.getByRole("button", { name: "Review publication" }));
  expect(await screen.findByText("Corrected draft · Revision 7")).toBeVisible();
  expect(submitPublicationGroup).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Confirm publication" }));
  expect(submitPublicationGroup).toHaveBeenCalledWith(
    "posts",
    { selection: [{ entryId: "hidden", revision: 7 }] },
    expect.any(String),
  );
});

test("recovers a lost acknowledgement after remount with the original key and confirmed pair", async () => {
  const user = userEvent.setup();
  const submit = vi
    .fn(async (_model: string, _input: unknown, _key: string) => ({ groupId: "accepted" }))
    .mockRejectedValueOnce(new Error("Connection lost"));
  const api = stubClient({
    listEntries: async () => entryList([entry]),
    submitPublicationGroup: submit,
  });
  const router = renderRoute("/content/posts", admin, api);
  await user.click(await screen.findByRole("checkbox", { name: "Select First post" }));
  await user.click(screen.getByRole("button", { name: "Review publication" }));
  await user.click(screen.getByRole("button", { name: "Confirm publication" }));
  await screen.findByText("Connection lost");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await router.navigate({ to: "/content" });
  await screen.findByRole("heading", { name: "Content" });
  await router.navigate({ to: "/content/$modelKey", params: { modelKey: "posts" } });
  await user.click(await screen.findByRole("button", { name: "Recover confirmed submission" }));
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  await waitFor(() => expect(router.state.location.search).toMatchObject({ group: "accepted" }));
});
