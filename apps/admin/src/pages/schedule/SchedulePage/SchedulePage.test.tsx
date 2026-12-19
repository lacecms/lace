import { waitFor, act, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { test, vi, expect } from "vitest";
import { AdminClientError } from "../../../shared/api/index.js";
import {
  logOut,
  sessionFor,
  appointment,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
const viewer = staticSessionSource({ id: "reader", role: "viewer" });
test("Library offers Schedule to readers on desktop and in the navigation sheet", async () => {
  const user = userEvent.setup();
  renderRoute("/schedule", viewer, stubClient());
  await screen.findByRole("heading", { name: "Schedule" });
  const check = (library: HTMLElement) => {
    const links = within(library).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Media", "Builds", "Schedule"]);
    expect(links.at(-1)).toHaveAttribute("aria-current", "page");
  };
  check(screen.getByRole("list", { name: "Library" }));
  await user.click(screen.getByRole("button", { name: "Open navigation" }));
  check(within(await screen.findByRole("dialog")).getByRole("list", { name: "Library" }));
});
test("direct navigation checks read permission before fetching", async () => {
  const listPublicationSchedules = vi.fn(stubClient().listPublicationSchedules);
  renderRoute(
    "/schedule",
    staticSessionSource({ id: "restricted", role: "admin", permissions: [] }),
    stubClient({ listPublicationSchedules }),
  );
  await screen.findByRole("heading", { name: "Access denied" });
  expect(screen.queryByRole("link", { name: "Schedule" })).toBeNull();
  expect(listPublicationSchedules).not.toHaveBeenCalled();
});
test("waits for the session and preserves a safe return", async () => {
  const session = Promise.withResolvers<null>();
  const listPublicationSchedules = vi.fn(stubClient().listPublicationSchedules);
  const router = renderRoute(
    "/schedule?view=results",
    { get: () => session.promise, invalidate: () => undefined },
    stubClient({ listPublicationSchedules }),
  );
  expect(screen.queryByText("Schedule")).toBeNull();
  await act(async () => session.resolve(null));
  await screen.findByRole("heading", { name: "Sign in" });
  expect(router.state.location.search).toEqual({ redirect: "/schedule?view=results" });
  expect(listPublicationSchedules).not.toHaveBeenCalled();
});

test.each(["", "?view=bogus&after=private", "?view=pending"])(
  "normalizes the selected view and navigates without a cursor %s",
  async (search) => {
    const user = userEvent.setup();
    const router = renderRoute("/schedule" + search, viewer, stubClient());
    const link = async (name: string) => screen.findByRole("link", { name, current: "page" });
    await link("Scheduled");
    await user.click(screen.getByRole("link", { name: "Results" }));
    await link("Results");
    expect(router.state.location.search).toEqual({ view: "results" });
    await act(async () => router.history.back());
    await link("Scheduled");
    await act(async () => router.history.forward());
    await link("Results");
    expect(screen.getByRole("link", { name: "Schedule" })).toHaveAttribute("aria-current", "page");
  },
);
test("restores Results from its URL", async () => {
  renderRoute("/schedule?view=results", viewer, stubClient());
  await screen.findByRole("link", { name: "Results", current: "page" });
});

const row = {
  entryId: "private-id",
  modelKey: "home",
  modelLabel: "Home",
  title: "Saved title",
  version: "private-version",
  schedule: appointment.schedule,
};
const pending = { now: appointment.schedule.requestedAt, intakeEnabled: false, items: [row] };
const completed = { ...row.schedule, completedAt: "2027-01-02T12:05:00.000Z" };
test("waiting uses server time including equality and preserves equal-time order", async () => {
  renderRoute(
    "/schedule",
    viewer,
    stubClient({
      listPublicationSchedules: async () => ({
        ...pending,
        items: [row, { ...row, entryId: "second", title: "Second" }],
      }),
    }),
  );
  await screen.findByText("Second");
  const rows = within(screen.getByRole("list", { name: "Publication schedule" })).getAllByRole(
    "listitem",
  );
  expect(rows[0]).toHaveTextContent("HomeSaved title");
  expect(rows[1]).toHaveTextContent("Second");
  expect(screen.getAllByText("Waiting for execution")).toHaveLength(2);
  expect(document.body).not.toHaveTextContent(/private-|2027-01-02T/);
});
test("results use the current title but preserve the receipt and display fallback attribution", async () => {
  vi.stubEnv("TZ", "Asia/Kolkata");
  try {
    renderRoute(
      "/schedule?view=results",
      viewer,
      stubClient({
        listPublicationSchedules: async () => ({
          ...pending,
          items: [
            {
              ...row,
              schedule: { ...completed, state: "published", revision: 6, targetVersion: 18 },
            },
            { ...row, entryId: "b", schedule: { ...completed, state: "current", revision: 2 } },
            {
              ...row,
              entryId: "c",
              schedule: { ...completed, state: "cancelled", reason: "manual" },
            },
            {
              ...row,
              entryId: "d",
              schedule: {
                ...completed,
                scheduler: { id: "private-user", displayName: "Unknown user" },
                state: "failed",
                reason: "invalid_draft",
              },
            },
          ],
        }),
      }),
    );
    await screen.findByText("Published");
    for (const label of [
      "Revision 6",
      "Target version 18",
      "Already current",
      "Revision 2",
      "Failed",
      "Cancelled",
      "Scheduled by Unknown user",
      "Cancelled by a publisher.",
      "The saved draft failed validation.",
    ])
      expect(screen.getByText(label)).toBeVisible();
    expect(screen.getAllByText(/Completed .*17:35.*UTC\+05:30/)).toHaveLength(4);
    expect(screen.getAllByText(/Requested for .*17:30/)).toHaveLength(4);
    expect(screen.getAllByText("Saved title")).toHaveLength(4);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("links every kind to its own editor and rereads on return after lifecycle changes", async () => {
  const user = userEvent.setup();
  const items = ["posts", "home", "settings", "authors"].map((modelKey, i) => ({
    ...row,
    modelKey,
    title: "Saved " + modelKey,
    entryId: "e" + i,
    schedule: {
      ...row.schedule,
      requestedAt: new Date(Date.parse(pending.now) + i * 60000).toISOString(),
    },
  }));
  let phase = "pending";
  const router = renderRoute(
    "/schedule",
    viewer,
    stubClient({
      listPublicationSchedules: async (view) => {
        const active = phase === "pending" || phase === "replaced";
        if (view === "pending") return { ...pending, items: active ? items : [] };
        return {
          ...pending,
          items:
            phase === "cancelled"
              ? [{ ...row, schedule: { ...completed, state: "cancelled", reason: "manual" } }]
              : [],
        };
      },
    }),
  );
  await screen.findByText("Saved authors");
  for (const item of items)
    expect(screen.getByRole("link", { name: item.title })).toHaveAttribute(
      "href",
      "/admin/content/" + item.modelKey + "/" + item.entryId,
    );
  expect(screen.getAllByText("Waiting for execution")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /publish|cancel schedule/i })).toBeNull();
  phase = "cancelled";
  await user.click(screen.getByRole("link", { name: "Results" }));
  await screen.findByText("Cancelled");
  phase = "replaced";
  items[0]!.title = "Replacement";
  await user.click(screen.getByRole("link", { name: "Scheduled" }));
  await screen.findByText("Replacement");
  phase = "trashed";
  await act(async () => router.navigate({ to: "/content" }));
  await act(async () => router.navigate({ to: "/schedule" }));
  await screen.findByRole("heading", { name: "Schedule" });
  expect(screen.queryByText("Replacement")).toBeNull();
});

const next = { ...pending, nextCursor: "opaque" };
const second = { ...row, entryId: "second", title: "Second" };
test("appends equal-time rows once, then restarts on focus, visibility and refresh", async () => {
  const user = userEvent.setup();
  const listPublicationSchedules = vi
    .fn(stubClient().listPublicationSchedules)
    .mockResolvedValueOnce(next)
    .mockResolvedValueOnce({ ...pending, items: [row, second] })
    .mockResolvedValue(pending);
  renderRoute("/schedule", viewer, stubClient({ listPublicationSchedules }));
  await user.click(await screen.findByText("Load more"));
  await screen.findByText("Second");
  expect(screen.getAllByText("Saved title")).toHaveLength(1);
  expect(screen.queryByText("Load more")).toBeNull();
  expect(listPublicationSchedules).toHaveBeenNthCalledWith(
    2,
    "pending",
    "opaque",
    expect.any(AbortSignal),
  );
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(screen.queryByText("Second")).toBeNull());
  document.dispatchEvent(new Event("visibilitychange"));
  await waitFor(() => expect(listPublicationSchedules).toHaveBeenCalledTimes(4));
  await user.click(screen.getByText("Refresh"));
  expect(listPublicationSchedules).toHaveBeenCalledTimes(5);
  expect(listPublicationSchedules.mock.calls.slice(2).every((call) => call[1] === undefined)).toBe(
    true,
  );
});
test("a late continuation cannot overwrite a refreshed replacement", async () => {
  const user = userEvent.setup();
  const late = Promise.withResolvers<typeof pending>();
  const listPublicationSchedules = vi
    .fn(stubClient().listPublicationSchedules)
    .mockResolvedValueOnce(next)
    .mockReturnValueOnce(late.promise)
    .mockResolvedValue({ ...pending, items: [{ ...row, title: "Moved", version: "new" }] });
  renderRoute("/schedule", viewer, stubClient({ listPublicationSchedules }));
  await user.click(await screen.findByText("Load more"));
  window.dispatchEvent(new Event("focus"));
  await screen.findByText("Moved");
  expect(listPublicationSchedules.mock.calls[1]?.[2]?.aborted).toBe(true);
  await act(async () => late.resolve({ ...pending, items: [second] }));
  expect(screen.queryByText("Second")).toBeNull();
  expect(screen.getByText("Moved")).toBeVisible();
});

test.each(["cursor", "changed"])(
  "retains accepted rows and restarts without the stale boundary (%s)",
  async (mode) => {
    const user = userEvent.setup();
    const read = vi.fn(stubClient().listPublicationSchedules).mockResolvedValueOnce(next);
    if (mode === "cursor")
      read.mockRejectedValueOnce(
        new AdminClientError({
          status: 422,
          code: "VALIDATION_FAILED",
          message: "bad",
          issues: [{ path: "/after", code: "invalid_value", message: "Invalid" }],
        }),
      );
    else
      read.mockResolvedValueOnce({
        ...pending,
        items: [{ ...row, version: "v2", title: "Changed" }],
      });
    read.mockResolvedValue({ ...pending, items: [second] });
    renderRoute("/schedule", viewer, stubClient({ listPublicationSchedules: read }));
    await user.click(await screen.findByText("Load more"));
    await screen.findByText("Restart list");
    expect(screen.getByText("Saved title")).toBeVisible();
    expect(screen.queryByText("Changed")).toBeNull();
    await user.click(screen.getByText("Restart list"));
    await screen.findByText("Second");
    expect(read.mock.calls.map((call) => call[1])).toEqual([undefined, "opaque", undefined]);
    expect(screen.queryByText("Saved title")).toBeNull();
  },
);
test("keeps failure distinct from empty and stale states", async () => {
  const user = userEvent.setup();
  const first = Promise.withResolvers<typeof pending>();
  const read = vi
    .fn(stubClient().listPublicationSchedules)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(pending)
    .mockRejectedValueOnce(new AdminClientError({ message: "private", requestId: "safe" }));
  renderRoute("/schedule", viewer, stubClient({ listPublicationSchedules: read }));
  await screen.findByLabelText("Loading schedule");
  first.reject(new Error("private"));
  await user.click(await screen.findByText("Try again"));
  await screen.findByText("Saved title");
  await user.click(screen.getByText("Refresh"));
  await screen.findByText("Schedule may be out of date");
  expect(screen.getByText("Saved title")).toBeVisible();
  expect(document.body).not.toHaveTextContent("private");
  await user.click(screen.getByText("Try again"));
  await screen.findByText("No scheduled publications");
  await user.click(screen.getByText("Results"));
  await screen.findByText("No results yet");
});
test.each([401, 403])("withholds cached rows on %i", async (status) => {
  const user = userEvent.setup();
  let current = await viewer.get();
  const read = vi
    .fn(stubClient().listPublicationSchedules)
    .mockResolvedValueOnce(next)
    .mockImplementation(async () => {
      if (status === 401) current = null;
      throw new AdminClientError({ status, message: "denied" });
    });
  renderRoute(
    "/schedule",
    { get: async () => current, invalidate: () => undefined },
    stubClient({ listPublicationSchedules: read }),
  );
  await user.click(await screen.findByText(status === 401 ? "Load more" : "Refresh"));
  await screen.findByRole("heading", { name: status === 401 ? "Sign in" : "Access denied" });
  expect(screen.queryByText("Saved title")).toBeNull();
});
test("sign-out during paging isolates a later account", async () => {
  const user = userEvent.setup();
  let current = await viewer.get();
  const late = Promise.withResolvers<typeof pending>();
  const read = vi
    .fn(stubClient().listPublicationSchedules)
    .mockResolvedValueOnce(next)
    .mockReturnValueOnce(late.promise);
  const router = renderRoute(
    "/schedule",
    { get: async () => current, invalidate: () => undefined },
    stubClient({
      listPublicationSchedules: read,
      signOut: async () => {
        current = null;
      },
    }),
  );
  await user.click(await screen.findByText("Load more"));
  await logOut(user);
  await screen.findByRole("heading", { name: "Sign in" });
  current = sessionFor({ id: "another", role: "viewer" });
  await act(async () => router.navigate({ to: "/schedule" }));
  await screen.findByText("No scheduled publications");
  await act(async () => late.resolve(pending));
  expect(screen.queryByText("Saved title")).toBeNull();
  expect(read.mock.calls.at(-1)?.[1]).toBeUndefined();
});

test("failed refresh after permission denial never reveals old rows", async () => {
  const user = userEvent.setup();
  const read = vi
    .fn(stubClient().listPublicationSchedules)
    .mockResolvedValueOnce(pending)
    .mockRejectedValueOnce(new AdminClientError({ status: 403, message: "denied" }))
    .mockRejectedValueOnce(new Error("offline"));
  renderRoute("/schedule", viewer, stubClient({ listPublicationSchedules: read }));
  await screen.findByText("Saved title");
  await user.click(screen.getByText("Refresh"));
  await screen.findByRole("heading", { name: "Access denied" });
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  expect(screen.queryByText("Saved title")).toBeNull();
  expect(screen.getByRole("heading", { name: "Access denied" })).toBeVisible();
});
