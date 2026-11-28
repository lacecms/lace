import * as v from "valibot";
import { expect, test } from "vitest";
import { backupStartRequestSchema, backupStatusSchema } from "./backups.js";

test("backup status uses a closed representation and success needs verified capture", () => {
  const time = "2026-11-26T12:00:00.000Z";
  const run = {
    id: "019acccc-29c0-7000-8000-000000000001",
    acceptedAt: time,
    startedAt: time,
    finishedAt: time,
    phase: "succeeded",
  };
  const status = { availability: "ready", canStart: true, latestRun: run };
  expect(v.safeParse(backupStatusSchema, status).success).toBe(false);
  const completed = { ...status, latestRun: { ...run, capturedAt: time } };
  expect(v.parse(backupStatusSchema, completed)).toEqual(completed);
  expect(
    v.safeParse(backupStatusSchema, {
      ...completed,
      latestRun: { ...completed.latestRun, archivePath: "/private" },
    }).success,
  ).toBe(false);
  expect(
    v.safeParse(backupStartRequestSchema, { expectedLatestRunId: null, args: [] }).success,
  ).toBe(false);
});
