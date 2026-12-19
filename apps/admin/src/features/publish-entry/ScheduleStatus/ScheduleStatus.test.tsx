import { act, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { renderInRouter, stubClient, appointment } from "../../../app/testing/index.js";
import type { PublicationScheduleDto } from "@lacecms/contracts";
import { ScheduleStatus } from "./index.js";

test("the server clock marks the appointment due without publishing or waiting for the next poll", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2031-01-01"));
    render(
      <ScheduleStatus
        sample={{ ...appointment, now: "2027-01-02T11:59:59.500Z", receivedAt: performance.now() }}
        failed={false}
        retry={vi.fn()}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(screen.queryByText("Waiting for execution")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText("Waiting for execution")).toBeVisible();
    expect(screen.getByText("Scheduled")).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

const completed = { ...appointment.schedule, completedAt: "2027-01-02T12:08:00.000Z" };
function receipt(schedule: NonNullable<PublicationScheduleDto["schedule"]>) {
  return (
    <ScheduleStatus
      sample={{ ...appointment, schedule, receivedAt: performance.now() }}
      failed={false}
      retry={vi.fn()}
    />
  );
}
test("a current receipt and every cancellation and failure explain the outcome without a build", () => {
  const view = render(receipt({ ...completed, state: "current", revision: 9 }));
  expect(screen.getByText("Already current")).toBeVisible();
  expect(screen.getByText("Revision 9")).toBeVisible();
  for (const reason of ["manual", "published", "unpublished", "trashed"] as const) {
    view.rerender(receipt({ ...completed, state: "cancelled", reason }));
    expect(screen.getByText("Cancelled")).toBeVisible();
    expect(screen.getByText(/publisher|immediately|unpublished|trash/)).toBeVisible();
  }
  for (const reason of [
    "authority_lost",
    "invalid_draft",
    "route_conflict",
    "dependency_unavailable",
    "attempts_exhausted",
  ] as const) {
    view.rerender(receipt({ ...completed, state: "failed", reason }));
    expect(screen.getByText("Failed")).toBeVisible();
    expect(screen.getByText(/no longer|validation|path|unavailable|attempts/)).toBeVisible();
  }
  expect(screen.queryByRole("link")).toBeNull();
});
const published = { ...completed, state: "published" as const, revision: 9, targetVersion: 30 };
test("localizes a delayed publication and follows a coalesced build only until failure", async () => {
  vi.stubEnv("TZ", "Asia/Kolkata");
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const listBuilds = vi
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [{ status: "failed", targetVersion: 31 }] });
    renderInRouter(receipt(published), { client: stubClient({ listBuilds }) });
    expect(await screen.findByText(/No covering build recorded for version 30/)).toBeVisible();
    expect(screen.getByText(/Requested for .*17:30/)).toBeVisible();
    expect(screen.getByText(/Completed .*17:38/)).toBeVisible();
    expect(screen.getByText("Revision 9")).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(await screen.findByText(/version 30 failed/)).toBeVisible();
    expect(screen.getByText("Published")).toBeVisible();
    expect(screen.getByRole("link", { name: "View builds" })).toHaveAttribute("href", "/builds");
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(listBuilds).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
});
test("unavailable history makes no dispatch claim", async () => {
  renderInRouter(receipt(published), {
    client: stubClient({
      listBuilds: async () => {
        throw new Error("secret");
      },
    }),
  });
  expect(await screen.findByText("Build history unavailable.")).toBeVisible();
  expect(screen.queryByText(/pending|secret/i)).toBeNull();
});
