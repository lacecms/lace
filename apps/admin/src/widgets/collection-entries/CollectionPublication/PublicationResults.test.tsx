import type { PublicationGroupPageDto } from "@lacecms/contracts";
import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test } from "vitest";
import {
  draftEntry,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";

test("shows the full recovered group and the last prerequisite on first display", async () => {
  const items = Array.from({ length: 50 }, (_, ordinal) => ({
    entryId: `entry-${ordinal}`,
    ordinal,
    label: `Post ${ordinal + 1}`,
    state: ordinal === 49 ? ("failed" as const) : ("current" as const),
    revision: 1,
    reason: ordinal === 49 ? "REFERENCE_UNPUBLISHED" : null,
    fieldPath: ordinal === 49 ? "/fields/author" : null,
    blocker: ordinal === 49 ? "author" : null,
  }));
  renderRoute(
    "/content/posts?group=one",
    staticSessionSource({ id: "publisher", role: "admin" }),
    stubClient({
      loadPublicationGroup: async (_model, groupId, cursor, limit = 20) => {
        const start = Number(cursor ?? 0);
        const end = start + limit;
        return {
          groupId,
          closedAt: "2026-11-28T10:00:00.000Z",
          counts: { failed: 1, pending: 0, current: 49, published: 0 },
          receipt: null,
          items: items.slice(start, end),
          ...(end < items.length && { nextCursor: String(end) }),
        };
      },
      loadEntry: async () => ({ ...draftEntry, model: { key: "authors", kind: "collection" } }),
    }),
  );
  const rows = within(await screen.findByRole("list", { name: "Entry results" })).getAllByRole(
    "listitem",
  );
  expect(rows.map((row) => within(row).getByText(/^Post /u).textContent)).toEqual(
    items.map((item) => item.label),
  );
  const last = within(rows[49]!);
  expect(last.getByText("/fields/author")).toBeVisible();
  expect(last.getByRole("checkbox", { name: "Include Post 50 in review" })).toBeChecked();
  expect(await last.findByRole("link", { name: /Review prerequisite/u })).toHaveAttribute(
    "href",
    "/admin/content/authors/author",
  );
  expect(screen.queryByRole("button", { name: "Show more results" })).toBeNull();
  expect(screen.getByText("No build requested.")).toBeVisible();
});

test("counts terminal outcomes and lets a keyboard user dismiss the closed group", async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pendingItems = Array.from({ length: 20 }, (_, ordinal) => ({
    entryId: `entry-${ordinal}`,
    ordinal,
    label: `Post ${ordinal + 1}`,
    revision: 1,
    state: "pending" as const,
    reason: null,
    fieldPath: null,
    blocker: null,
  }));
  let result: PublicationGroupPageDto = {
    groupId: "one",
    closedAt: null,
    counts: { published: 0, current: 0, failed: 0, pending: 20 },
    receipt: null,
    items: pendingItems,
  };
  function update(next: Partial<PublicationGroupPageDto>) {
    result = { ...result, ...next };
    return act(() => queryClient.invalidateQueries({ queryKey: ["admin", "publication-group"] }));
  }
  const router = renderRoute(
    "/content/posts?group=one",
    staticSessionSource({ id: "publisher", role: "admin" }),
    stubClient({
      loadPublicationGroup: async () => result,
      listBuilds: async () => ({
        items: [
          {
            id: "build",
            status: "accepted",
            targetVersion: 9,
            requestedAt: "2026-11-28T10:00:00.000Z",
            requestedBy: "publisher",
            reason: "publication",
          },
        ],
      }),
    }),
    { queryClient },
  );
  const progress = await screen.findByRole("progressbar", { name: "Publication progress" });
  expect(progress).toHaveAttribute("aria-valuenow", "0");
  expect(progress).toHaveAttribute("aria-valuemax", "20");
  expect(screen.queryByRole("button", { name: "Dismiss results" })).toBeNull();

  const counts = { published: 7, current: 2, failed: 1, pending: 10 };
  const mixedItems: PublicationGroupPageDto["items"] = [
    ...pendingItems.slice(0, 7).map((item) => ({ ...item, state: "published" as const })),
    ...pendingItems.slice(7, 9).map((item) => ({ ...item, state: "current" as const })),
    { ...pendingItems[9]!, state: "failed", reason: "CONTENT_REVISION_CONFLICT" },
    ...pendingItems.slice(10),
  ];
  await update({ counts, items: mixedItems });
  await waitFor(() => expect(progress).toHaveAttribute("aria-valuenow", "10"));
  expect(progress).toHaveAttribute("aria-valuetext", "10 of 20 entries processed");
  const list = within(screen.getByRole("list", { name: "Entry results" }));
  expect(list.getAllByText("Published", { exact: true })[0]).toHaveAttribute(
    "data-variant",
    "success",
  );
  expect(list.getAllByText("Already current", { exact: true })[0]).toHaveAttribute(
    "data-variant",
    "secondary",
  );
  expect(list.getByText("Failed", { exact: true })).toHaveAttribute("data-variant", "destructive");
  expect(list.getAllByText("Pending", { exact: true })[0]).toHaveAttribute(
    "data-variant",
    "warning",
  );

  await update({
    counts: { ...counts, published: 17, pending: 0 },
    closedAt: "2026-11-28T10:00:00.000Z",
    receipt: { eventId: "event", targetVersion: 9, coalesced: true },
    items: mixedItems.map((item) => ({
      ...item,
      state: item.state === "pending" ? "published" : item.state,
    })),
  });
  expect(await screen.findByRole("heading", { name: "Publication complete" })).toBeVisible();
  expect(screen.queryByRole("progressbar", { name: "Publication progress" })).toBeNull();
  expect(screen.getByText("17 published · 2 already current · 1 failed · 0 pending")).toBeVisible();
  expect(await screen.findByText(/was accepted by the provider/u)).toBeVisible();
  expect(screen.getByRole("link", { name: "View builds" })).toHaveAttribute(
    "href",
    "/admin/builds",
  );
  screen.getByRole("button", { name: "Dismiss results" }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(router.state.location.search).not.toHaveProperty("group"));
  expect(screen.queryByRole("region", { name: "Publication results" })).toBeNull();
});
