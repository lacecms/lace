import { expect, test, vi } from "vitest";
import { actorId, unixMilliseconds, type Actor } from "@lacecms/domain";
import { sha256CanonicalJson } from "@lacecms/content";
import {
  PublicationScheduleUseCases,
  newPublicationSchedule,
  type ScheduleManagementPort,
  type ContentUseCases,
} from "../index.js";
const admin = { id: actorId("admin"), role: "admin" } as const;
const request = {
  entryId: "post",
  operation: "schedule",
  expectedVersion: null,
  requestedAt: 100,
  revision: 1,
  acknowledgeLatest: true,
  requestKey: "k",
} as const;
function fixture(enabled = true) {
  const inspect = vi.fn<ScheduleManagementPort["inspect"]>().mockResolvedValue(null);
  const prepare = vi.fn<ContentUseCases["prepareScheduledPublication"]>();
  const cancel = vi.fn<ScheduleManagementPort["cancel"]>();
  const admit = vi.fn<ScheduleManagementPort["admit"]>();
  const cases = new PublicationScheduleUseCases(
    { inspect, cancel, admit },
    { prepareScheduledPublication: prepare },
    { now: () => unixMilliseconds(10) },
    { next: () => "id" },
    () => enabled,
  );
  return { cases, inspect, prepare, cancel, admit };
}
test.each([
  { ...admin, role: "viewer" },
  { ...admin, role: "editor" },
  { ...admin, authority: { permissions: ["content:publish"], operations: ["publish"] } },
] satisfies Actor[])("denies $role before lookup", async (actor) => {
  const { cases, inspect } = fixture();
  await expect(cases.manage(actor, request)).rejects.toMatchObject({
    code: "AUTHORIZATION_DENIED",
  });
  expect(inspect).not.toHaveBeenCalled();
});
test("rejects malformed, unconfirmed and non-future input before preparation", async () => {
  const { cases, prepare } = fixture();
  for (const delta of [
    { requestedAt: 9 },
    { requestedAt: 10 },
    { acknowledgeLatest: false },
    { revision: 0 },
    { requestKey: "" },
  ])
    expect(await cases.manage(admin, { ...request, ...delta })).toEqual({
      kind: "invalid",
      reason: "input",
    });
  expect(prepare).not.toHaveBeenCalled();
});
test("paused intake allows cancellation and replays even past the deadline", async () => {
  const { cases, inspect, cancel, prepare } = fixture(false);
  expect(await cases.manage(admin, request)).toEqual({ kind: "unavailable" });
  const old = { ...request, requestedAt: 5 };
  const command = {
    operation: "schedule",
    actorId: admin.id,
    requestKey: "k",
    inputDigest: await sha256CanonicalJson(["schedule", "post", "admin", null, 1, 5, true]),
  } as const;
  const pending = newPublicationSchedule({
    ...old,
    command,
    now: 1,
    scheduleId: "s",
    version: "v",
  });
  inspect.mockResolvedValue(pending);
  expect(await cases.manage(admin, old)).toEqual({ kind: "accepted", schedule: pending });
  expect(await cases.manage(admin, request)).toEqual({ kind: "conflict" });
  await cases.manage(admin, {
    operation: "cancel",
    entryId: "post",
    requestKey: "new",
    expectedVersion: "v",
  });
  expect(cancel).toHaveBeenCalledOnce();
  expect(prepare).not.toHaveBeenCalled();
});
