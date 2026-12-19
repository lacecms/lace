import { afterEach, expect, test, vi } from "vitest";
import { localInstant, resolveMinute, serverNow } from "./schedule-time.js";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
test("rejects invalid calendar components and a skipped minute", () => {
  vi.stubEnv("TZ", "America/New_York");
  for (const [date, time] of [
    ["2027-02-29", "12:00"],
    ["2027-04-31", "12:00"],
    ["2027-11-02", "24:00"],
    ["2027-01-01", "1:3"],
  ])
    expect(resolveMinute(date!, time!)).toBeUndefined();
  expect(resolveMinute("2027-03-14", "02:30")).toEqual([]);
});
test("enumerates both offsets in order, and displays the same instant in another viewing zone", () => {
  vi.stubEnv("TZ", "America/New_York");
  const choices = resolveMinute("2027-11-07", "01:30");
  expect(choices?.map(({ offset, iso }) => [offset, iso])).toEqual([
    ["UTC−04:00", "2027-11-07T05:30:00.000Z"],
    ["UTC−05:00", "2027-11-07T06:30:00.000Z"],
  ]);
  expect(localInstant(choices![1]!.iso)).toContain("01:30 · America/New_York (UTC−05:00)");
  vi.stubEnv("TZ", "Asia/Kathmandu");
  expect(localInstant("2027-11-07T06:30:15.250Z")).toMatch(/12:15:15.250 .*UTC\+05:45/);
  expect(resolveMinute("2027-11-07", "12:15")?.[0]?.iso).toBe(choices![1]!.iso);
});
test("uses monotonic elapsed time despite device skew at the exact due boundary", () => {
  const sample = { now: "2027-01-01T10:00:00.000Z", receivedAt: 100 };
  const due = Date.parse("2027-01-01T10:10:00.000Z");
  vi.spyOn(Date, "now").mockReturnValue(due + 600000);
  const elapsed = vi.spyOn(performance, "now").mockReturnValue(600099);
  expect(serverNow(sample)).toBe(due - 1);
  elapsed.mockReturnValue(600100);
  expect(serverNow(sample)).toBe(due);
});
