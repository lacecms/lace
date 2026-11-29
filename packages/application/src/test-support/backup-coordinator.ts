import { expect } from "vitest";
import type { BackupTransition } from "../backup/coordinator.js";
import type { BackupCoordinator } from "../ports/backup.js";

export interface CoordinatorFixture extends BackupCoordinator {
  heartbeat(ready: boolean): Promise<void>;
  reopen(): Promise<void>;
  transition(id: string, owner: string, change: BackupTransition): Promise<boolean>;
}

export async function checkBackupCoordinator(fixture: CoordinatorFixture) {
  const request = { actorId: "owner", idempotencyKey: "one-request", expectedLatestRunId: null };
  expect(await fixture.request(request)).toMatchObject({ code: "BACKUP_UNAVAILABLE" });
  await fixture.heartbeat(true);
  const [first, other] = await Promise.all([
    fixture.request(request),
    fixture.request({ ...request, actorId: "other" }),
  ]);
  expect(first.kind).toBe("accepted");
  if (first.kind !== "accepted") throw new Error("Expected the first allocated backup.");
  expect(other).toMatchObject({ code: "BACKUP_BUSY" });
  const id = first.receipt.runId;
  const owner = "019acccc-29c0-7000-8000-000000000021";
  await fixture.reopen();
  expect(await fixture.request(request)).toEqual(first);
  expect(await fixture.transition(id, owner, { kind: "prepare" })).toBe(true);
  expect(
    await fixture.transition(id, "019acccc-29c0-7000-8000-000000000022", { kind: "capture" }),
  ).toBe(false);
  expect(await fixture.transition(id, owner, { kind: "capture" })).toBe(true);
  expect(
    await fixture.transition(id, owner, { kind: "resume", capture: { capturedAt: 5_000 } }),
  ).toBe(true);
  expect(await fixture.transition(id, owner, { kind: "finish", recovered: false })).toBe(true);
  expect(await fixture.status()).toMatchObject({
    canStart: false,
    latestRun: { phase: "failed", capturedAt: 5_000, recoveryRequired: true },
  });
  expect(await fixture.transition(id, owner, { kind: "finish", recovered: true })).toBe(true);
  expect(await fixture.status()).toMatchObject({ latestRun: { phase: "succeeded" } });
  await fixture.heartbeat(true);
  expect(await fixture.request({ ...request, idempotencyKey: "stale" })).toMatchObject({
    code: "BACKUP_STATE_CHANGED",
  });
  const next = await fixture.request({
    ...request,
    idempotencyKey: "next",
    expectedLatestRunId: id,
  });
  expect(next.kind).toBe("accepted");
  expect(await fixture.request(request)).toMatchObject({ kind: "rejected" });
  await fixture.heartbeat(false);
  expect(await fixture.status()).toMatchObject({ availability: "unavailable", canStart: false });
}
