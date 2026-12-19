import { expect, test } from "vitest";
import {
  isPublicationSchedule,
  newPublicationSchedule,
  scheduleCandidateLimit,
  type StorePublicationSchedule,
} from "./publication-schedules.js";

const input = {
  entryId: "entry",
  scheduleId: "appointment",
  version: "version",
  expectedVersion: null,
  now: 0,
  requestedAt: 50,
  command: { operation: "schedule", actorId: "admin", requestKey: "key", inputDigest: "digest" },
} satisfies StorePublicationSchedule;
const pending = newPublicationSchedule(input);
const done = { ...pending, processAt: null, notifyAt: null, completedAt: 55, updatedAt: 55 };
const published = { ...done, state: "published", revision: 3, targetVersion: 5 };
const cancelled = {
  ...done,
  state: "cancelled",
  reason: "manual",
  command: { ...input.command, operation: "cancel", actorId: "other" },
};

test("pending starts detached and unclaimed, eligibility and lease clocks can diverge", () => {
  expect(pending.command).not.toBe(input.command);
  expect(pending).toMatchObject({
    processAt: 50,
    notifyAt: 50,
    attempts: 0,
    leaseGeneration: 0,
    leaseUntil: null,
  });
  expect(
    isPublicationSchedule({
      ...pending,
      processAt: 80,
      notifyAt: 90,
      leaseUntil: 75,
      attempts: 1,
      leaseGeneration: Number.MAX_SAFE_INTEGER,
    }),
  ).toBe(true);
  for (const change of [
    { expectedVersion: input.version },
    { expectedVersion: "" },
    { version: "" },
    { now: -1 },
    { requestedAt: Infinity },
  ]) {
    expect(() => newPublicationSchedule({ ...input, ...change })).toThrow();
  }
});

test("only complete receipts and safe outcomes are accepted", () => {
  for (const value of [
    pending,
    published,
    cancelled,
    { ...done, state: "current", revision: 2 },
    { ...done, state: "failed", reason: "authority_lost" },
    { ...done, state: "cancelled", reason: "trashed" },
  ])
    expect(isPublicationSchedule(value)).toBe(true);
  for (const value of [
    null,
    done,
    { ...pending, state: "unknown" },
    { ...pending, completedAt: 1 },
    { ...pending, schedulerId: "other" },
    { ...pending, command: { ...input.command, inputDigest: "" } },
    { ...published, revision: 0 },
    { ...published, targetVersion: null },
    { ...published, state: "current" },
    { ...published, completedAt: 49 },
    { ...published, completedAt: 56 },
    { ...published, reason: "unexpected" },
    { ...cancelled, command: input.command },
    { ...done, state: "failed", reason: "private details" },
    { ...published, processAt: 1 },
    { ...published, notifyAt: 1 },
    { ...published, leaseUntil: 90 },
  ])
    expect(isPublicationSchedule(value)).toBe(false);
});

test.each([-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  "rejects unsafe time or count %s",
  (value) => {
    for (const key of [
      "createdAt",
      "updatedAt",
      "requestedAt",
      "processAt",
      "notifyAt",
      "leaseUntil",
      "attempts",
      "leaseGeneration",
    ])
      expect(isPublicationSchedule({ ...pending, [key]: value })).toBe(false);
    for (const key of ["completedAt", "revision", "targetVersion"])
      expect(isPublicationSchedule({ ...published, [key]: value })).toBe(false);
    expect(() => scheduleCandidateLimit(value, 1)).toThrow();
    expect(() => scheduleCandidateLimit(0, value)).toThrow();
  },
);

test("bounds discovery before SQL", () => {
  expect(scheduleCandidateLimit(0, 4)).toBe(4);
  expect(scheduleCandidateLimit(0, 101)).toBe(100);
  expect(() => scheduleCandidateLimit(0, 0)).toThrow();
});
