import { expect, test, vi } from "vitest";
import { actorId, unixMilliseconds, type Actor } from "@lacecms/domain";
import { PublicationScheduleReads, type ScheduleReaderPort } from "../index.js";

function fixture() {
  const readEntry = vi.fn<ScheduleReaderPort["readEntry"]>().mockResolvedValue(null);
  const list = vi.fn<ScheduleReaderPort["list"]>().mockResolvedValue({ items: [] });
  const reads = new PublicationScheduleReads(
    { readEntry, list },
    { now: () => unixMilliseconds(15) },
    () => false,
  );
  return { reads, readEntry, list };
}

const query = { view: "results", limit: 2 } as const;
test.each(["admin", "editor", "viewer"] as const)("reads during pause as %s", async (role) => {
  const { reads, readEntry } = fixture();
  const actor = { role, id: actorId("reader") };
  expect(await reads.entry(actor, "home")).toEqual({
    now: 15,
    intakeEnabled: false,
    schedule: null,
  });
  readEntry.mockResolvedValueOnce("missing");
  expect(await reads.entry(actor, "retained")).toBeNull();
  expect(await reads.list(actor, query)).toEqual({ now: 15, intakeEnabled: false, items: [] });
});
test("rejects delegated readers before any lookup", async () => {
  const { reads, readEntry, list } = fixture();
  const actor: Actor = {
    role: "admin",
    id: actorId("reader"),
    authority: { permissions: ["content:read", "content:publish"], operations: ["publish"] },
  };
  for (const read of [() => reads.entry(actor, "home"), () => reads.list(actor, query)])
    await expect(read()).rejects.toMatchObject({ code: "AUTHORIZATION_DENIED" });
  expect(readEntry).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
});
