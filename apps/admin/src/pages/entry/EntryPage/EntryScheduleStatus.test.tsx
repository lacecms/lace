import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { test, expect, vi } from "vitest";
import {
  appointment,
  draftEntry,
  noSchedule,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import type { AdminClient } from "../../../shared/api/index.js";
const viewer = staticSessionSource({ id: "reader", role: "viewer" });
test.each([
  { kind: "page", path: "/" },
  { kind: "collection", route: "/posts/:slug" },
  { kind: "collection" },
  { kind: "global" },
] as const)("shows live and scheduled state to a viewer of %o", async (kind) => {
  const model = { ...kind, key: "posts" };
  renderRoute(
    "/content/posts/entry-1",
    viewer,
    stubClient({
      listModels: async () => ({
        items: [{ ...model, fields: {}, blocks: [], version: 1 }],
        listQueryLimits: { maxSearchLength: 200, maxLikePatternBytes: null },
      }),
      loadEntry: async () => ({
        ...draftEntry,
        model,
        published: { ...draftEntry.draft, state: "published", revision: 1 },
      }),
      loadPublicationSchedule: async () => ({ ...appointment, now: "2027-01-02T12:05:00.000Z" }),
    }),
  );
  const card = await screen.findByRole("region", { name: "Publication status" });
  expect(await within(card).findByText("Waiting for execution")).toBeVisible();
  expect(card).toHaveTextContent("LiveRevision 1");
  expect(card).toHaveTextContent("DraftRevision 2");
  expect(card).toHaveTextContent("Scheduled by Sam Carter");
  expect(card).toHaveTextContent(/Requested for .*UTC[+−]/);
  expect(card).not.toHaveTextContent(/private-|opaque-|2027-01-|editor-1/);
  expect(screen.queryByRole("button", { name: /publish|schedule|change time/i })).toBeNull();
});
test("distinguishes unavailable, stale and verified absence without disabling editing", async () => {
  const read = vi
    .fn<AdminClient["loadPublicationSchedule"]>()
    .mockRejectedValueOnce(new Error("secret"))
    .mockResolvedValueOnce(appointment)
    .mockRejectedValueOnce(new Error("secret"))
    .mockResolvedValue(noSchedule);
  const user = userEvent.setup();
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "a", role: "admin" }),
    stubClient({ loadPublicationSchedule: read }),
  );
  await screen.findByText("Schedule unavailable.");
  expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
  expect(screen.getByRole("textbox", { name: "Title" })).toBeEnabled();
  await user.click(screen.getByText("Retry schedule read"));
  await screen.findByText("Scheduled");
  window.dispatchEvent(new Event("focus"));
  await screen.findByText("Schedule may be out of date.");
  expect(screen.getByText("Scheduled")).toBeVisible();
  await user.click(screen.getByText("Retry schedule read"));
  expect(await screen.findByText("No publication scheduled")).toBeVisible();
});
