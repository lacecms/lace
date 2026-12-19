import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { userEvent, type UserEvent } from "@testing-library/user-event";
import type { PublicationScheduleDto } from "@lacecms/contracts";
import { afterEach, expect, test, vi } from "vitest";
import {
  appointment,
  draftEntry,
  noSchedule,
  renderRoute,
  sessionFor,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import { AdminClientError, type AdminClient } from "../../../shared/api/index.js";

const admin = staticSessionSource({ id: "publisher", role: "admin" });
const path = "/content/posts/entry-1";
const cancelled = {
  ...appointment,
  version: "after",
  schedule: {
    ...appointment.schedule,
    state: "cancelled" as const,
    reason: "manual" as const,
    completedAt: appointment.now,
  },
};
const failed = {
  ...appointment,
  version: "result",
  schedule: {
    ...appointment.schedule,
    state: "failed" as const,
    reason: "invalid_draft" as const,
    completedAt: appointment.now,
  },
};
function mount(
  initial: PublicationScheduleDto,
  overrides: Partial<AdminClient> = {},
  session = admin,
) {
  let current = initial;
  const loadPublicationSchedule = vi.fn<AdminClient["loadPublicationSchedule"]>(
    async () => current,
  );
  const saveDraft = vi.fn(),
    publishEntry = vi.fn(),
    listBuilds = vi.fn();
  const putPublicationSchedule = vi.fn<AdminClient["putPublicationSchedule"]>(
    async (_id, input) => {
      current = {
        ...appointment,
        version: "fresh",
        schedule: {
          ...appointment.schedule,
          scheduler: { id: "publisher", displayName: "New publisher" },
          requestedAt: input.requestedAt,
        },
      };
      return current;
    },
  );
  const cancelPublicationSchedule = vi.fn<AdminClient["cancelPublicationSchedule"]>(
    async () => (current = cancelled),
  );
  const user = userEvent.setup();
  const router = renderRoute(
    path,
    session,
    stubClient({
      loadEntry: async () => ({
        ...draftEntry,
        draft: { ...draftEntry.draft, revision: 7 },
        published: { ...draftEntry.draft, state: "published", revision: 6 },
      }),
      loadPublicationSchedule,
      saveDraft,
      publishEntry,
      listBuilds,
      putPublicationSchedule,
      cancelPublicationSchedule,
      ...overrides,
    }),
  );
  return {
    router,
    user,
    loadPublicationSchedule,
    saveDraft,
    publishEntry,
    listBuilds,
    putPublicationSchedule,
    cancelPublicationSchedule,
    update: (value: PublicationScheduleDto) => {
      current = value;
    },
  };
}
async function choose(user: UserEvent) {
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2027-11-07" } });
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "01:30" } });
  await user.click(screen.getByLabelText(/UTC−05:00/));
  await user.click(screen.getByLabelText(/latest saved draft/));
  await user.click(screen.getByText("Confirm schedule"));
}
async function start(user: UserEvent) {
  await user.click(await screen.findByRole("button", { name: "Publish" }));
  await user.click(await screen.findByLabelText("Schedule for later"));
}
afterEach(() => vi.unstubAllEnvs());
test.each([noSchedule, appointment, failed])(
  "PUT guards the observed version $version and saved revision, independently of authorship",
  async (initial) => {
    vi.stubEnv("TZ", "America/New_York");
    const { user, saveDraft, publishEntry, listBuilds, putPublicationSchedule } = mount(initial);
    await screen.findByText(
      initial === appointment
        ? "Scheduled"
        : initial === failed
          ? "Failed"
          : "No publication scheduled",
    );
    if (initial === appointment) await user.click(screen.getByText("Change time"));
    else await start(user);
    if (initial === failed)
      expect(screen.getByRole("dialog")).toHaveTextContent(/replaces the failed result/);
    await choose(user);
    expect(await screen.findByText("Scheduled by New publisher")).toBeVisible();
    expect(putPublicationSchedule).toHaveBeenCalledExactlyOnceWith("entry-1", {
      expectedVersion: initial.version,
      expectedRevision: 7,
      acknowledgeLatest: true,
      requestedAt: "2027-11-07T06:30:00.000Z",
      idempotencyKey: expect.stringMatching(/^[0-9A-Z]{26}$/),
    });
    expect(screen.getByRole("region", { name: "Publication status" })).toHaveTextContent(
      "LiveRevision 6",
    );
    expect(screen.getByText("Publication scheduled.")).toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(publishEntry).not.toHaveBeenCalled();
    expect(listBuilds).not.toHaveBeenCalled();
  },
);
test("paused intake permits confirmed dirty cancellation, locks writes and ignores late reads", async () => {
  const delayed = Promise.withResolvers<typeof cancelled>();
  const late = Promise.withResolvers<typeof appointment>();
  const cancel = vi.fn(() => delayed.promise);
  const { user, saveDraft, loadPublicationSchedule, update } = mount(
    { ...appointment, intakeEnabled: false },
    { cancelPublicationSchedule: cancel },
  );
  await screen.findByText(/time changes are paused/);
  expect(screen.queryByText("Change time")).toBeNull();
  await user.type(screen.getByLabelText("Title"), "!");
  await user.click(screen.getByRole("button", { name: "Save and publish" }));
  expect(screen.getByLabelText("Schedule for later")).toBeDisabled();
  await user.keyboard("{Escape}");
  await user.click(screen.getByText("Cancel schedule"));
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/Sam Carter.*unsaved edits/);
  expect(cancel).not.toHaveBeenCalled();
  await user.click(screen.getByText("Confirm cancellation"));
  expect(cancel).toHaveBeenCalledExactlyOnceWith("entry-1", {
    expectedVersion: "opaque-1",
    idempotencyKey: expect.any(String),
  });
  expect(screen.getByText("Confirm cancellation")).toBeDisabled();
  await user.keyboard("{Control>}s{/Control}");
  expect(screen.getByLabelText("Entry actions")).toBeDisabled();
  expect(screen.getByLabelText("Save draft")).toBeDisabled();
  loadPublicationSchedule.mockReturnValueOnce(late.promise);
  window.dispatchEvent(new Event("focus"));
  update(cancelled);
  delayed.resolve(cancelled);
  await screen.findByText("Cancelled");
  await act(async () => late.resolve(appointment));
  expect(screen.queryByText("Scheduled")).toBeNull();
  expect(screen.getByLabelText("Title")).toHaveValue("First post!");
  expect(screen.getByText("Unsaved changes")).toBeVisible();
  expect(saveDraft).not.toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "Publication status" })).toHaveTextContent(
    "LiveRevision 6",
  );
});
test("replacement during cancellation review requires another explicit review", async () => {
  const { user, update, cancelPublicationSchedule } = mount(appointment);
  await user.click(await screen.findByText("Cancel schedule"));
  update({ ...appointment, version: "replacement" });
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(screen.getByText("Confirm cancellation")).toBeDisabled());
  expect(within(screen.getByRole("dialog")).getByText(/schedule changed/)).toBeVisible();
  expect(cancelPublicationSchedule).not.toHaveBeenCalled();
});

test("a lost PUT replays after execution, a pause and a changed clock without rebuilding the request", async () => {
  vi.stubEnv("TZ", "America/New_York");
  const published = {
    ...appointment,
    version: "complete",
    now: "2027-11-07T06:35:00.000Z",
    intakeEnabled: false,
    schedule: {
      ...appointment.schedule,
      requestedAt: "2027-11-07T06:30:00.000Z",
      state: "published" as const,
      revision: 9,
      targetVersion: 30,
      completedAt: "2027-11-07T06:35:00.000Z",
    },
  };
  const put = vi
    .fn<AdminClient["putPublicationSchedule"]>()
    .mockRejectedValueOnce(new Error("secret"))
    .mockResolvedValue(published);
  const { user, update } = mount(noSchedule, {
    putPublicationSchedule: put,
    listBuilds: async () => ({ items: [] }),
  });
  await screen.findByText("No publication scheduled");
  await start(user);
  await choose(user);
  expect(await screen.findByRole("alert")).toHaveTextContent(/result is uncertain/);
  expect(screen.queryByText("secret")).toBeNull();
  await user.keyboard("{Escape}");
  update(published);
  window.dispatchEvent(new Event("focus"));
  await screen.findByText(/time changes are paused/);
  await user.click(screen.getByText("Review previous request"));
  expect(put).toHaveBeenCalledOnce();
  await user.click(screen.getByText("Retry exact request"));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect(put.mock.calls[1]).toEqual(put.mock.calls[0]);
  expect(screen.getByText("Revision 9")).toBeVisible();
  expect(screen.queryByText("Review previous request")).toBeNull();
});
test("malformed DELETE replays the original version, then 409 requires fresh dirty review", async () => {
  const cancel = vi
    .fn<AdminClient["cancelPublicationSchedule"]>()
    .mockRejectedValueOnce(
      new AdminClientError({ message: "The Lace API returned an invalid response." }),
    )
    .mockRejectedValueOnce(
      new AdminClientError({ status: 409, message: "private", requestId: "req-42" }),
    )
    .mockResolvedValue(cancelled);
  const loadEntry = vi.fn(async () => draftEntry);
  const { user, update } = mount(appointment, { cancelPublicationSchedule: cancel, loadEntry });
  await screen.findByText("Scheduled");
  await user.type(screen.getByLabelText("Title"), "!");
  await user.click(screen.getByText("Cancel schedule"));
  await user.click(screen.getByText("Confirm cancellation"));
  await screen.findByText(/result is uncertain/);
  await user.keyboard("{Escape}");
  update({
    ...appointment,
    version: "replacement",
    schedule: {
      ...appointment.schedule,
      scheduler: { id: "other", displayName: "Second publisher" },
    },
  });
  window.dispatchEvent(new Event("focus"));
  await screen.findByText("Scheduled by Second publisher");
  await user.click(screen.getByText("Review previous request"));
  await user.click(screen.getByText("Retry exact request"));
  expect(await screen.findByRole("alert")).toHaveTextContent(/draft changed.*req-42/);
  expect(cancel.mock.calls[1]).toEqual(cancel.mock.calls[0]);
  expect(loadEntry).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Retry exact request")).toBeNull();
  await user.click(screen.getByText("Back to entry"));
  expect(screen.getByLabelText("Title")).toHaveValue("First post!");
  await user.click(screen.getByText("Cancel schedule"));
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/Second publisher/);
  update(cancelled);
  await user.click(screen.getByText("Confirm cancellation"));
  await screen.findByText("Cancelled");
  expect(cancel.mock.calls[2]![1].expectedVersion).toBe("replacement");
  expect(cancel.mock.calls[2]![1].idempotencyKey).not.toBe(cancel.mock.calls[0]![1].idempotencyKey);
  expect(screen.getByLabelText("Title")).toHaveValue("First post!");
});
test.each([
  [422, "/requestedAt", /new publication time/],
  [422, "/acknowledgeLatest", /confirm publication/],
  [422, "", /fields, path and dependencies/],
  [503, "", /paused/],
  [404, "", /missing or inactive/],
] as const)(
  "definitive rejection %s %s retires the attempt and guides correction",
  async (status, pointer, message) => {
    vi.stubEnv("TZ", "America/New_York");
    const put = vi.fn<AdminClient["putPublicationSchedule"]>().mockRejectedValueOnce(
      new AdminClientError({
        status,
        message: "private",
        code: status === 503 ? "PUBLICATION_SCHEDULE_UNAVAILABLE" : "VALIDATION_FAILED",
        issues: [{ code: "invalid_value", message: "private", path: pointer }],
      }),
    );
    const { user, update } = mount(appointment, { putPublicationSchedule: put });
    await user.click(await screen.findByText("Change time"));
    if (status === 503) update({ ...appointment, intakeEnabled: false });
    await choose(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByText(/private|Retry exact request/)).toBeNull();
    await user.click(screen.getByText("Back to entry"));
    expect(screen.getByText("Scheduled")).toBeVisible();
    if (status === 503) {
      expect(screen.queryByText("Change time")).toBeNull();
      expect(screen.getByText("Cancel schedule")).toBeEnabled();
    }
    if (status === 422 && pointer === "/requestedAt") {
      await user.click(screen.getByText("Change time"));
      expect(screen.getByLabelText("Time")).toHaveValue("");
      expect(screen.getByLabelText(/latest saved draft/)).not.toBeChecked();
      put.mockResolvedValue(appointment);
      await choose(user);
      expect(put.mock.calls[1]![1].idempotencyKey).not.toBe(put.mock.calls[0]![1].idempotencyKey);
    }
  },
);

test.each([true, false])(
  "losing publication access removes the open review and clears retry %s",
  async (retry) => {
    let session = sessionFor({ id: "publisher", role: "admin" });
    const cancel = vi.fn().mockRejectedValue(new Error("network"));
    const { user, router } = mount(
      appointment,
      { cancelPublicationSchedule: cancel },
      { get: async () => session, invalidate: vi.fn() },
    );
    await user.click(await screen.findByText("Cancel schedule"));
    if (retry) {
      await user.click(screen.getByText("Confirm cancellation"));
      await screen.findByText("Retry exact request");
    }
    session = sessionFor({ id: "publisher", role: "editor" });
    await act(async () => {
      await router.invalidate();
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      screen.queryByRole("button", {
        name: /publish|cancel schedule|change time|retry|previous request/i,
      }),
    ).toBeNull();
    expect(screen.getByText("Scheduled")).toBeVisible();
    session = sessionFor({ id: "publisher", role: "admin" });
    await act(async () => {
      await router.invalidate();
    });
    await screen.findByText("Cancel schedule");
    expect(screen.queryByText("Review previous request")).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(retry ? 1 : 0);
  },
);
test.each([401, 403])(
  "schedule %i respects session recovery and dirty navigation",
  async (status) => {
    let expired = false;
    const source = {
      get: vi.fn(async () => (expired ? null : sessionFor({ id: "publisher", role: "admin" }))),
      invalidate: vi.fn(),
    };
    const { user } = mount(
      appointment,
      {
        cancelPublicationSchedule: async () => {
          expired = status === 401;
          throw new AdminClientError({ status, message: "secret", requestId: "req-5" });
        },
      },
      source,
    );
    await screen.findByText("Scheduled");
    const reads = source.get.mock.calls.length;
    await user.type(screen.getByLabelText("Title"), "!");
    await user.click(screen.getByText("Cancel schedule"));
    await user.click(screen.getByText("Confirm cancellation"));
    if (status === 403) {
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/permission.*req-5/);
      expect(alert).toHaveFocus();
      expect(source.invalidate).not.toHaveBeenCalled();
      expect(source.get).toHaveBeenCalledTimes(reads);
      await user.keyboard("{Escape}");
      expect(screen.getByLabelText("Title")).toHaveValue("First post!");
    } else {
      await screen.findByRole("alertdialog", { name: "Discard unsaved changes?" });
      expect(screen.getByLabelText("Title")).toHaveValue("First post!");
      await user.click(screen.getByRole("button", { name: "Leave without saving" }));
      expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
      expect(source.invalidate).toHaveBeenCalled();
    }
  },
);
test("focus returns to publication and announces cancellation when the trigger disappears", async () => {
  const { user } = mount(appointment);
  const trigger = await screen.findByText("Cancel schedule");
  trigger.focus();
  await user.keyboard("{Enter}");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.keyboard("{Enter}");
  await user.click(screen.getByText("Confirm cancellation"));
  const card = await screen.findByRole("region", { name: "Publication status" });
  await waitFor(() => expect(card).toHaveFocus());
  expect(within(card).getByRole("status")).toHaveTextContent("Publication schedule updated.");
  expect(screen.queryByText("Cancel schedule")).toBeNull();
});
test("keyboard review contains focus through a repeated minute, escape restores Publish without a write", async () => {
  vi.stubEnv("TZ", "America/New_York");
  const { user, putPublicationSchedule } = mount(noSchedule);
  await screen.findByText("No publication scheduled");
  const trigger = screen.getByRole("button", { name: "Publish" });
  trigger.focus();
  await user.keyboard("{Enter}");
  const dialog = await screen.findByRole("dialog");
  expect(screen.getByLabelText("Publish now")).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByLabelText("Schedule for later")).toBeChecked();
  await user.tab();
  const date = screen.getByLabelText("Date");
  expect(date).toHaveFocus();
  fireEvent.change(date, { target: { value: "2027-11-07" } });
  await user.tab();
  const time = screen.getByLabelText("Time");
  expect(time).toHaveFocus();
  fireEvent.change(time, { target: { value: "01:30" } });
  await user.tab();
  expect(screen.getByLabelText(/UTC−04:00/)).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByLabelText(/UTC−05:00/)).toBeChecked();
  await user.tab();
  await user.keyboard(" ");
  expect(screen.getByLabelText(/latest saved draft/)).toBeChecked();
  for (let n = 0; n < 6; n++) {
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  }
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(putPublicationSchedule).not.toHaveBeenCalled();
});

test("a late PUT cannot replace the next account's observation or unlock a retry", async () => {
  vi.stubEnv("TZ", "America/New_York");
  let session = sessionFor({ id: "publisher", role: "admin" });
  const pending = Promise.withResolvers<typeof appointment>();
  const put = vi.fn(() => pending.promise);
  const { user, router } = mount(
    noSchedule,
    { putPublicationSchedule: put },
    { get: async () => session, invalidate: vi.fn() },
  );
  await screen.findByText("No publication scheduled");
  await start(user);
  await choose(user);
  expect(screen.getByText("Confirm schedule")).toBeDisabled();
  expect(screen.getByLabelText("Entry actions")).toBeDisabled();
  session = sessionFor({ id: "second", role: "admin" });
  await act(async () => {
    await router.invalidate();
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(async () => {
    pending.resolve(appointment);
    await pending.promise;
  });
  await waitFor(() => expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled());
  expect(screen.getByText("No publication scheduled")).toBeVisible();
  expect(screen.queryByText("Review previous request")).toBeNull();
  expect(put).toHaveBeenCalledOnce();
});
