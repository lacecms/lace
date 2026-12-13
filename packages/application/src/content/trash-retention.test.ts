import { contentEntryId, unixMilliseconds } from "@lacecms/domain";
import { expect, test, vi } from "vitest";
import type { TrashExpiryPort } from "../ports/entry-trash.js";
import { isTrashPurgeDue, TrashExpiryUseCases, trashPurgeDeadline } from "./trash-retention.js";

test("each move freezes its own deadline using UTC days across a daylight-saving change", () => {
  const first = unixMilliseconds(Date.parse("2026-10-24T20:00:00.000Z"));
  const later = unixMilliseconds(Date.parse("2026-11-03T20:00:00.000Z"));
  const a = trashPurgeDeadline({ retentionDays: 30 }, first);
  const b = trashPurgeDeadline({ retentionDays: 7 }, later);
  expect(a).toBe(Date.parse("2026-11-23T20:00:00.000Z"));
  expect(b).toBe(Date.parse("2026-11-10T20:00:00.000Z"));
});

test("a pause preserves due deadlines and moves made during it stay undated after resume", () => {
  const move = unixMilliseconds(1_000);
  const enabled = { retentionDays: 7 };
  const paused = { retentionDays: null };
  const due = trashPurgeDeadline(enabled, move);
  if (due === null) throw new Error("Expected a dated entry.");
  const undated = trashPurgeDeadline(paused, move);
  expect(undated).toBeNull();

  expect(isTrashPurgeDue(enabled, due, unixMilliseconds(due - 1))).toBe(false);
  expect(isTrashPurgeDue(enabled, due, due)).toBe(true);
  expect(isTrashPurgeDue(paused, due, due)).toBe(false);
  const resumed = unixMilliseconds(due + 1);
  expect(isTrashPurgeDue(enabled, due, resumed)).toBe(true);
  expect(isTrashPurgeDue(enabled, undated, resumed)).toBe(false);
  expect(trashPurgeDeadline(enabled, resumed)).toBe(resumed + 7 * 86_400_000);
});

test("the last canonical UTC millisecond is representable and the next is rejected", () => {
  const last = Date.parse("9999-12-31T23:59:59.999Z");
  const day = { retentionDays: 1 };
  expect(trashPurgeDeadline(day, unixMilliseconds(last - 86_400_000))).toBe(last);
  expect(() => trashPurgeDeadline(day, unixMilliseconds(last - 86_400_000 + 1))).toThrow(
    "config.trash.retentionDays",
  );
});

test("internal expiry skips reads and writes while paused and rechecks due time before purging", async () => {
  const due = {
    entryId: contentEntryId("post"),
    expectedRevision: 9,
    purgeAt: unixMilliseconds(50),
  };
  let now = unixMilliseconds(100);
  const clock = { now: () => now };
  const expiry = {
    listDueTrash: vi.fn<TrashExpiryPort["listDueTrash"]>().mockResolvedValue([due]),
    purgeDueTrashEntry: vi.fn<TrashExpiryPort["purgeDueTrashEntry"]>().mockResolvedValue("purged"),
  };
  const paused = new TrashExpiryUseCases(clock, { retentionDays: null }, expiry);
  await expect(paused.due(20)).resolves.toEqual([]);
  await expect(paused.purge(due)).resolves.toBe("skipped");
  expect(expiry.listDueTrash).not.toHaveBeenCalled();
  expect(expiry.purgeDueTrashEntry).not.toHaveBeenCalled();

  const resumed = new TrashExpiryUseCases(clock, { retentionDays: 30 }, expiry);
  await expect(resumed.due(20)).resolves.toEqual([due]);
  expect(expiry.listDueTrash).toHaveBeenCalledWith(now, 20);
  now = unixMilliseconds(49);
  await expect(resumed.purge(due)).resolves.toBe("skipped");
  expect(expiry.purgeDueTrashEntry).not.toHaveBeenCalled();
  now = unixMilliseconds(50);
  await expect(resumed.purge(due)).resolves.toBe("purged");
  expect(expiry.purgeDueTrashEntry).toHaveBeenCalledWith({ ...due, now });
});
