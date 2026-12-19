import { act, fireEvent, screen, within, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { adminQueryKeys } from "../../../shared/api/index.js";
import { afterEach, expect, test, vi } from "vitest";
import {
  appointment,
  draftEntry,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import type { AdminClient } from "../../../shared/api/index.js";
const admin = staticSessionSource({ id: "publisher", role: "admin" });
const path = "/content/posts/entry-1";
test.each([
  { kind: "page", path: "/" },
  { kind: "collection", route: "/posts/:slug" },
  { kind: "collection" },
  { kind: "global" },
] as const)("review distinguishes draft delivery for %o", async (kind) => {
  const model = { ...kind, key: "posts" };
  const user = userEvent.setup();
  renderRoute(
    path,
    admin,
    stubClient({
      listModels: async () => ({
        items: [{ ...model, fields: {}, blocks: [], version: 1 }],
        listQueryLimits: { maxSearchLength: 200, maxLikePatternBytes: null },
      }),
      loadEntry: async () => ({
        ...draftEntry,
        model,
        draft: { ...draftEntry.draft, slug: "future" },
        published: { ...draftEntry.draft, state: "published", revision: 1, slug: "live" },
      }),
      loadPublicationSchedule: async () => appointment,
    }),
  );
  await screen.findByText("Scheduled");
  await user.click(screen.getByRole("button", { name: "Publish" }));
  await user.click(screen.getByLabelText("Schedule for later"));
  const dialog = screen.getByRole("dialog", { name: "Schedule publication" });
  expect(dialog).toHaveTextContent(/revision 2.*delayed.*build.*deployment/);
  expect(dialog).toHaveTextContent(/replaces the appointment scheduled by Sam Carter/);
  expect(dialog).toHaveTextContent(
    /editors, imports and MCP.*after the requested time.*Unsaved edits stay private/,
  );
  expect(within(dialog).getByRole("checkbox", { name: /latest saved draft/ })).not.toBeChecked();
  if ("route" in kind || kind.kind === "page") {
    expect(dialog).toHaveTextContent(/provisional.*rechecks.*without reserving/);
    if ("route" in kind) expect(dialog).toHaveTextContent("/posts/future");
  } else {
    expect(dialog).toHaveTextContent(
      kind.kind === "global" ? /global affects pages/ : /record can appear on other pages/,
    );
    expect(dialog).not.toHaveTextContent(/path|posts\//);
  }
});
test.each([true, false])(
  "dirty scheduling never saves implicitly and reopening defaults to immediate (save separately %s)",
  async (separately) => {
    const user = userEvent.setup();
    const putPublicationSchedule = vi.fn();
    const saved = { ...draftEntry, draft: { ...draftEntry.draft, revision: 3 } };
    const saveDraft = vi.fn(async () => saved);
    const publishEntry = vi.fn<AdminClient["publishEntry"]>(async () => ({
      entry: saved,
      build: { status: "queued", targetVersion: 5 },
      publication: "published",
    }));
    renderRoute(path, admin, stubClient({ saveDraft, publishEntry, putPublicationSchedule }));
    await screen.findByText("No publication scheduled");
    await user.type(screen.getByLabelText("Title"), "!");
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await user.click(screen.getByLabelText("Schedule for later"));
    expect(screen.getByRole("dialog")).toHaveTextContent("save your changes separately");
    expect(within(screen.getByRole("dialog")).queryByRole("checkbox")).toBeNull();
    await user.keyboard("{Escape}");
    expect(saveDraft).not.toHaveBeenCalled();
    expect(publishEntry).not.toHaveBeenCalled();
    if (separately) {
      await user.click(screen.getByLabelText("Save draft"));
      await screen.findByText("Saved revision 3");
      await user.click(screen.getByRole("button", { name: "Publish" }));
      await user.click(screen.getByLabelText("Schedule for later"));
      expect(screen.getByRole("dialog")).toHaveTextContent("Review saved revision 3");
      expect(screen.getByRole("checkbox", { name: /latest saved draft/ })).not.toBeChecked();
    } else {
      await user.click(screen.getByRole("button", { name: "Save and publish" }));
      expect(screen.getByLabelText("Publish now")).toBeChecked();
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Save and publish" }),
      );
      await screen.findByText(/Build for version 5/);
      expect(publishEntry).toHaveBeenCalledWith(
        "entry-1",
        expect.objectContaining({ expectedRevision: 3 }),
      );
    }
    expect(saveDraft).toHaveBeenCalledOnce();
    expect(putPublicationSchedule).not.toHaveBeenCalled();
  },
);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
test("rejects a gap and confirms a chosen repeated minute, renewing consent on offset and time changes", async () => {
  vi.stubEnv("TZ", "America/New_York");
  const user = userEvent.setup();
  renderRoute(path, admin, stubClient());
  await screen.findByText("No publication scheduled");
  await user.click(screen.getByRole("button", { name: "Publish" }));
  await user.click(screen.getByLabelText("Schedule for later"));
  const date = screen.getByLabelText("Date"),
    time = screen.getByLabelText("Time");
  fireEvent.change(date, { target: { value: "2027-03-14" } });
  fireEvent.change(time, { target: { value: "02:30" } });
  expect(time).toHaveAccessibleDescription(/does not exist/);
  fireEvent.change(date, { target: { value: "2027-11-07" } });
  fireEvent.change(time, { target: { value: "01:30" } });
  const first = screen.getByLabelText(/UTC−04:00/),
    second = screen.getByLabelText(/UTC−05:00/);
  const consent = screen.getByLabelText(/latest saved draft/);
  expect(first).not.toBeChecked();
  expect(second).not.toBeChecked();
  expect(consent).toBeDisabled();
  await user.click(first);
  await user.click(consent);
  await user.click(second);
  expect(consent).not.toBeChecked();
  expect(screen.getByText("7 Nov 2027, 06:30 UTC")).toBeVisible();
  expect(screen.getByText(/01:30 · America.*UTC−05:00/)).toBeVisible();
  await user.click(consent);
  expect(screen.getByText("Confirm schedule")).toBeEnabled();
  fireEvent.change(time, { target: { value: "01:31" } });
  expect(consent).not.toBeChecked();
  expect(screen.getByText("Confirm schedule")).toBeDisabled();
});
test("validates against server time and resets consent across revision, version and zone changes", async () => {
  vi.stubEnv("TZ", "UTC");
  const user = userEvent.setup();
  const queryClient = new QueryClient();
  renderRoute(path, admin, stubClient(), { queryClient });
  await screen.findByText("No publication scheduled");
  await user.click(screen.getByRole("button", { name: "Publish" }));
  await user.click(screen.getByLabelText("Schedule for later"));
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-01-01T10:20:00.000Z"));
  for (const change of ["draft", "version", "zone"]) {
    const date = screen.getByLabelText("Date"),
      time = screen.getByLabelText("Time");
    fireEvent.change(date, { target: { value: "2027-01-01" } });
    fireEvent.change(time, { target: { value: "10:00" } });
    expect(time).toHaveAccessibleDescription(/future minute/);
    fireEvent.change(time, { target: { value: "10:10" } });
    await user.click(screen.getByLabelText(/latest saved draft/));
    expect(screen.getByText("Confirm schedule")).toBeEnabled();
    await act(async () => {
      if (change === "draft")
        queryClient.setQueryData(adminQueryKeys.entry("entry-1"), {
          ...draftEntry,
          draft: { ...draftEntry.draft, revision: 8 },
        });
      if (change === "version")
        queryClient.setQueryData(adminQueryKeys.publicationSchedule("entry-1", "publisher"), {
          ...appointment,
          receivedAt: performance.now(),
        });
      if (change === "zone") {
        vi.stubEnv("TZ", "Asia/Kathmandu");
        window.dispatchEvent(new Event("focus"));
      }
    });
    await waitFor(() => expect(screen.getByLabelText(/latest saved draft/)).not.toBeChecked());
    expect(screen.getByText("Confirm schedule")).toBeDisabled();
    if (change === "draft") expect(screen.getByRole("dialog")).toHaveTextContent("revision 8");
  }
});
