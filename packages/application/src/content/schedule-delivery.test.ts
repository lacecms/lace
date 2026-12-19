import { expect, test, vi } from "vitest";
import { unixMilliseconds } from "@lacecms/domain";
import type {
  ScheduleExecutionSummary,
  ScheduleProcessingPort,
} from "../ports/schedule-commands.js";
import { deliverPublicationSchedule } from "./schedule-delivery.js";

const success = {
  scheduleId: "id",
  attempts: 2,
  requestedAt: 10,
  state: "published",
  targetVersion: 4,
  reason: null,
  completedAt: 80,
  processAt: null,
} as const;
function fixture(row: ScheduleExecutionSummary = success) {
  const summary = vi.fn<() => Promise<ScheduleExecutionSummary | null>>(async () => ({
    ...row,
    title: "secret",
    requestKey: "secret",
  }));
  const schedules: ScheduleProcessingPort = {
    claim: vi.fn(async () => null),
    recover: vi.fn(async () => row.state),
    load: vi.fn(),
    settle: vi.fn(),
    retry: vi.fn(),
    publish: vi.fn(),
  };
  const logger = { info: vi.fn(), error: vi.fn() };
  const run = () =>
    deliverPublicationSchedule(
      { ...schedules, summary },
      "id",
      { prepareScheduledPublication: vi.fn() },
      { now: () => unixMilliseconds(100) },
      logger,
    );
  return { summary, logger, run, schedules };
}

test("reports only durable fields and uses completion time for lateness", async () => {
  const { run, logger } = fixture();
  expect(await run()).toBe("published");
  expect(logger.info).toHaveBeenCalledWith({
    component: "publication-schedule",
    scheduleId: "id",
    requestedAt: "10",
    attempts: "2",
    retries: "1",
    overdueMs: "70",
    outcome: "published",
    targetVersion: "4",
    completedAt: "80",
  });
  const pending = fixture({
    ...success,
    state: "pending",
    attempts: 1,
    targetVersion: null,
    completedAt: null,
    processAt: 60100,
  });
  await pending.run();
  expect(pending.logger.info).toHaveBeenCalledWith(
    expect.objectContaining({ overdueMs: "90", retries: "0", nextRetryAt: "60100" }),
  );
  for (const reason of ["attempts_exhausted", "invalid_draft"] as const) {
    const failed = fixture({
      ...success,
      state: "failed",
      attempts: 5,
      targetVersion: null,
      reason,
    });
    await failed.run();
    expect(failed.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ reason, attempts: "5", retries: "4" }),
    );
  }
});
test.each(["replacement", "storage", "sink"])(
  "keeps the original outcome on %s failure",
  async (mode) => {
    const { run, summary, logger, schedules } = fixture();
    if (mode === "replacement") summary.mockResolvedValue(null);
    if (mode === "storage") summary.mockRejectedValue(Error("secret"));
    if (mode === "sink")
      logger.info.mockImplementation(() => {
        throw Error("secret");
      });
    expect(await run()).toBe("published");
    expect(schedules.claim).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith({
      component: "publication-schedule",
      outcome: "summary_unavailable",
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("secret");
  },
);
