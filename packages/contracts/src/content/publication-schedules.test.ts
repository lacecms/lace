import { expect, test } from "vitest";
import * as v from "valibot";
import {
  parsePublicationGroupDelivery,
  parsePublicationScheduleDelivery,
  parseTrashGroupDelivery,
  publicationSchedulePutSchema,
  publicationScheduleCancelSchema,
  publicationScheduleQuerySchema,
  idempotencyKeySchema,
  resolveExpectedRevision,
  transportError,
  publicationScheduleSchema,
  publicationSchedulePageSchema,
  toPublicationScheduleDto,
} from "../index.js";
const now = "2026-01-01T00:00:00.000Z";
const status = { now, intakeEnabled: false };
const base = {
  scheduleId: "one",
  scheduler: { id: "a", displayName: "Ada" },
  requestedAt: 0,
  version: "v",
  completedAt: 1,
  revision: null,
  targetVersion: null,
  reason: null,
  command: "private",
  leaseUntil: 50,
};
const pending = { ...base, state: "pending", completedAt: null } as const;
test("projects only the fields of each state on entries and pages", () => {
  expect(v.is(publicationScheduleSchema, { ...status, ...toPublicationScheduleDto(null) })).toBe(
    true,
  );
  for (const row of [
    pending,
    { ...base, state: "published", revision: 6, targetVersion: 8 },
    { ...base, state: "current", revision: 6 },
    { ...base, state: "failed", reason: "invalid_draft" },
    { ...base, state: "cancelled", reason: "manual" },
  ] as const) {
    const dto = toPublicationScheduleDto(row);
    expect(dto.schedule?.requestedAt).toBe("1970-01-01T00:00:00.000Z");
    expect(v.is(publicationScheduleSchema, { ...status, ...dto })).toBe(true);
    expect(
      v.is(publicationSchedulePageSchema, {
        ...status,
        items: [{ ...dto, entryId: "home", modelKey: "home", title: "Home", modelLabel: "Page" }],
      }),
    ).toBe(true);
    expect(JSON.stringify(dto)).not.toMatch(/private|leaseUntil/);
  }
});
test("rejects inconsistent versions, extra metadata and incomplete receipts", () => {
  const dto = { ...status, ...toPublicationScheduleDto(pending) };
  for (const change of [
    { version: null },
    { version: " " },
    { schedule: null },
    { command: "private" },
  ])
    expect(v.is(publicationScheduleSchema, { ...dto, ...change })).toBe(false);
  for (const change of [
    { revision: 1 },
    { leaseUntil: 123 },
    { requestKey: "k" },
    { state: "failed", completedAt: now, reason: "secret" },
    { state: "published", completedAt: now, revision: 1 },
    { state: "current", completedAt: now, revision: 1, targetVersion: 2 },
  ]) {
    expect(
      v.is(publicationScheduleSchema, { ...dto, schedule: { ...dto.schedule, ...change } }),
    ).toBe(false);
  }
});

test("schedule preconditions are independent and canonical", () => {
  const put = { expectedVersion: null, requestedAt: now, acknowledgeLatest: true };
  expect(v.is(publicationSchedulePutSchema, put)).toBe(true);
  expect(v.is(publicationSchedulePutSchema, { ...put, expectedRevision: 7 })).toBe(true);
  for (const extra of [
    { expectedVersion: undefined },
    { expectedVersion: " " },
    { expectedRevision: 0 },
    { expectedRevision: 2 ** 53 },
    { requestedAt: "2026-01-01T00:00:00.000+00:00" },
    { requestedAt: "2026-02-31T12:34:56.000Z" },
    { acknowledgeLatest: 1 },
    { command: "k" },
  ])
    expect(v.is(publicationSchedulePutSchema, { ...put, ...extra })).toBe(false);
  expect(v.is(publicationScheduleCancelSchema, { expectedVersion: "v" })).toBe(true);
  for (const body of [
    put,
    {},
    { expectedVersion: null },
    { expectedVersion: "v", expectedRevision: 2 },
  ])
    expect(v.is(publicationScheduleCancelSchema, body)).toBe(false);
  for (const key of [undefined, "", "a b", "a".repeat(256)])
    expect(v.is(idempotencyKeySchema, key)).toBe(false);
  expect(resolveExpectedRevision({ ifMatch: '"7"' })).toBe(7);
  for (const ifMatch of ['W/"7"', '"8"', "*"])
    expect(() => resolveExpectedRevision({ expectedRevision: 7, ifMatch })).toThrow();
  expect(transportError("PUBLICATION_SCHEDULE_UNAVAILABLE")).toMatchObject({
    status: 503,
    body: { error: { code: "PUBLICATION_SCHEDULE_UNAVAILABLE" } },
  });
});
test("operational query grammar and cursor bounds", () => {
  expect(v.parse(publicationScheduleQuerySchema, {})).toEqual({ view: "pending", limit: 50 });
  for (const limit of ["1", "100"])
    expect(v.is(publicationScheduleQuerySchema, { view: "results", limit, after: "x" })).toBe(true);
  for (const query of [
    { view: "all" },
    { limit: "01" },
    { limit: "101" },
    { after: "" },
    { after: "x".repeat(4097) },
    { mode: "pending" },
  ])
    expect(v.is(publicationScheduleQuerySchema, query)).toBe(false);
});

test("shared Queue protocols are strict and disjoint", () => {
  const schedule = { version: 1, type: "publication-schedule", scheduleId: "id" };
  const group = { version: 1, groupId: "id" };
  const bodies = [schedule, group, { ...group, type: "trash-group" }];
  const parsers = [
    parsePublicationScheduleDelivery,
    parsePublicationGroupDelivery,
    parseTrashGroupDelivery,
  ];
  for (const [i, parse] of parsers.entries()) {
    for (const [j, body] of bodies.entries()) expect(parse(body)).toEqual(i === j ? body : null);
    for (const extra of [
      { actor: "private" },
      { revision: 1 },
      { requestedAt: 1 },
      { ...group },
      { type: "unknown" },
      { version: 2 },
      ...["", " ", "x".repeat(256), 1, null].map((scheduleId) => ({ scheduleId })),
    ])
      expect(parse({ ...schedule, ...extra })).toBeNull();
  }
});
