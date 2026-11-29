import type { BackupCoordinator } from "@lacecms/application";
import { actorId } from "@lacecms/domain";
import { expect, test, vi } from "vitest";
import { admin, fixture, json } from "../test-support/app-harness.js";

const statusPath = "/api/v1/admin/backups/status";
const startPath = "/api/v1/admin/backups";
const runId = "019acccc-29c0-7000-8000-000000000001";

function start(
  body: unknown = { expectedLatestRunId: null },
  headers: Record<string, string> = {},
) {
  return {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "one-request", ...headers },
    body: JSON.stringify(body),
  };
}

function coordinator() {
  return {
    status: vi.fn<BackupCoordinator["status"]>(async () => ({
      availability: "ready",
      canStart: true,
      latestRun: null,
    })),
    request: vi.fn<BackupCoordinator["request"]>(async () => ({
      kind: "accepted",
      receipt: { runId },
    })),
  };
}

test("returns only protected backup status and accepts a fixed request", async () => {
  const backupCoordinator = coordinator();
  const { app } = await fixture({ backupCoordinator });
  const status = await json(app, statusPath);
  expect(status.body).toEqual({ availability: "ready", canStart: true, latestRun: null });
  expect(status.response.headers.get("cache-control")).toBe("no-store");
  const created = await json(app, startPath, start());
  expect(created.response.status).toBe(202);
  expect(created.response.headers.get("cache-control")).toBe("no-store");
  expect(created.body).toEqual({ runId });
  expect(backupCoordinator.request).toHaveBeenCalledWith({
    actorId: admin.id,
    expectedLatestRunId: null,
    idempotencyKey: "one-request",
  });
  backupCoordinator.status.mockResolvedValueOnce({
    availability: "ready",
    canStart: false,
    latestRun: {
      id: runId,
      phase: "failed",
      reason: "service_resume_failed",
      acceptedAt: 1_000,
      startedAt: 2_000,
      capturedAt: 3_000,
      finishedAt: 4_000,
      recoveryRequired: true,
    },
  });
  expect((await json(app, statusPath)).body.latestRun).toEqual({
    id: runId,
    phase: "failed",
    reason: "service_resume_failed",
    acceptedAt: "1970-01-01T00:00:01.000Z",
    startedAt: "1970-01-01T00:00:02.000Z",
    capturedAt: "1970-01-01T00:00:03.000Z",
    finishedAt: "1970-01-01T00:00:04.000Z",
    recoveryRequired: true,
  });
});

test("uses the shared credential boundary before accessing the coordinator", async () => {
  const backupCoordinator = coordinator();
  for (const role of ["viewer", "editor"] as const) {
    const { app } = await fixture({ backupCoordinator, actor: { id: actorId(role), role } });
    expect((await json(app, statusPath)).response.status).toBe(403);
    const refused = await json(app, startPath, start());
    expect(refused.response.status).toBe(403);
    expect(refused.response.headers.get("cache-control")).toBe("no-store");
  }
  const { app: anonymous } = await fixture({ backupCoordinator, actor: null });
  const missing = await json(anonymous, statusPath);
  expect(missing.response.status).toBe(401);
  expect(missing.response.headers.get("www-authenticate")).toBe('Session realm="lace"');

  const { app } = await fixture({
    backupCoordinator,
    resolveActor: async (request) =>
      request.headers.get("origin") === "https://foreign.test" ? "request-denied" : admin,
  });
  for (const token of ["build", "import", "delegated"]) {
    expect(
      (await json(app, statusPath, { headers: { authorization: `Bearer ${token}` } })).response
        .status,
    ).toBe(403);
  }
  const foreign = await json(app, startPath, start(undefined, { origin: "https://foreign.test" }));
  expect(foreign.response.status).toBe(403);
  expect(backupCoordinator.status).not.toHaveBeenCalled();
  expect(backupCoordinator.request).not.toHaveBeenCalled();
});

test("validates the request and distinguishes conflicts from runner unavailability", async () => {
  const backupCoordinator = coordinator();
  const { app } = await fixture({ backupCoordinator });
  const malformed = [
    start({ expectedLatestRunId: null, output: "/outside" }),
    start({ expectedLatestRunId: "invalid" }),
    start(undefined, { "idempotency-key": "" }),
    { ...start(), headers: { "content-type": "application/json" } },
  ];
  for (const input of malformed) {
    const result = await json(app, startPath, input);
    expect(result.response.status).toBe(422);
    expect(result.response.headers.get("cache-control")).toBe("no-store");
  }
  expect(backupCoordinator.request).not.toHaveBeenCalled();
  for (const code of [
    "BACKUP_BUSY",
    "BACKUP_STATE_CHANGED",
    "BACKUP_IDEMPOTENCY_CONFLICT",
  ] as const) {
    backupCoordinator.request.mockResolvedValueOnce({ kind: "rejected", code });
    const result = await json(app, startPath, start());
    expect(result.response.status).toBe(409);
    expect(result.body.error.code).toBe(code);
  }
  const { app: disabled } = await fixture({});
  expect((await json(disabled, statusPath)).body).toEqual({
    availability: "disabled",
    canStart: false,
    latestRun: null,
  });
  const unavailable = await json(disabled, startPath, start());
  expect(unavailable.response.status).toBe(503);
  expect(unavailable.body.error.code).toBe("BACKUP_UNAVAILABLE");
});
