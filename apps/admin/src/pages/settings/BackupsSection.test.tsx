import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderRoute, stubClient as client, staticSessionSource } from "../../app/testing/index.js";

test("backup requires confirmation and shows the verified archive separately from recovery", async () => {
  const user = userEvent.setup();
  const runId = "019acccc-29c0-7000-8000-000000000001";
  let submitted = false;
  const createBackup = vi.fn(async () => {
    submitted = true;
    return { runId };
  });
  const at = "2026-11-26T12:00:00.000Z";
  renderRoute(
    "/settings",
    staticSessionSource({ id: "admin-1", role: "admin" }),
    client({
      createBackup,
      loadBackupStatus: async () => ({
        availability: "ready",
        canStart: !submitted,
        latestRun: submitted
          ? {
              id: runId,
              phase: "failed",
              acceptedAt: at,
              startedAt: at,
              capturedAt: at,
              finishedAt: at,
              reason: "service_resume_failed",
              recoveryRequired: true,
            }
          : null,
      }),
    }),
  );
  const backups = within(await screen.findByRole("region", { name: "Backups" }));
  await backups.findByText("No backup runs yet.");
  const button = backups.getByRole("button", { name: "Create backup" });
  await user.click(button);
  const dialog = screen.getByRole("dialog", { name: "Create backup?" });
  expect(dialog).toHaveTextContent("temporarily unavailable");
  await user.keyboard("{Escape}");
  expect(createBackup).not.toHaveBeenCalled();
  await user.click(button);
  await user.click(screen.getByRole("button", { name: "Start backup" }));
  await backups.findByText("Latest backup · Failed");
  expect(backups.getByText("Archive verified", { exact: false })).toBeInTheDocument();
  expect(backups.getByText(/operator action is required/iu)).toBeInTheDocument();
  expect(button).toBeDisabled();
  expect(createBackup).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      expectedLatestRunId: null,
      idempotencyKey: expect.any(String),
    }),
  );
});
