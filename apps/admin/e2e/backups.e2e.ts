import { expect, test } from "@playwright/test";
import { sessionPath, sessionSummary } from "./support/session.js";
import { expectNoAccessibilityViolations } from "./support/accessibility.js";

test("an administrator confirms backup by keyboard and sees the durable result after downtime", async ({
  page,
}) => {
  let submitted = 0;
  let recovered = false;
  const runId = "019acccc-29c0-7000-8000-000000000001";
  const timestamp = "2026-11-26T12:00:00.000Z";
  await page.setViewportSize({ width: 320, height: 800 });
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      const json = (body: unknown, status = 200) => route.fulfill({ json: body, status });
      if (pathname === sessionPath) return json(sessionSummary({ id: "admin", role: "admin" }));
      if (pathname === "/api/v1/setup/state") return json({ setupComplete: true });
      if (pathname === "/api/v1/admin/settings/status")
        return json({
          configuredModels: 1,
          engineVersion: "test",
          ready: true,
          email: { provider: "none" },
          mcp: { enabled: false, endpoint: "https://cms.test/mcp" },
        });
      if (pathname === "/api/v1/admin/content-models")
        return json({ items: [], listQueryLimits: { maxSearchLength: 200 } });
      if (pathname === "/api/v1/admin/backups") {
        expect(request.method()).toBe("POST");
        expect(request.headers()["idempotency-key"]).toBeTruthy();
        expect(request.postDataJSON()).toEqual({ expectedLatestRunId: null });
        submitted += 1;
        return json({ runId }, 202);
      }
      if (pathname === "/api/v1/admin/backups/status") {
        if (submitted && !recovered)
          return json({ error: { code: "BACKUP_UNAVAILABLE", message: "Maintenance" } }, 503);
        return json({
          availability: "ready",
          canStart: true,
          latestRun: recovered
            ? {
                id: runId,
                phase: "succeeded",
                acceptedAt: timestamp,
                startedAt: timestamp,
                capturedAt: timestamp,
                finishedAt: timestamp,
              }
            : null,
        });
      }
      return json({ items: [] });
    },
  );
  await page.goto("/admin/settings");
  const backups = page.getByRole("region", { name: "Backups" });
  const button = backups.getByRole("button", { name: "Create backup" });
  await expect(button).toBeEnabled();
  await expectNoAccessibilityViolations(page, "Backups Settings at 320 px");
  await button.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Create backup?" });
  await expect(dialog).toBeVisible();
  await expectNoAccessibilityViolations(page, "Backups confirmation at 320 px");
  await dialog.getByRole("button", { name: "Start backup" }).press("Enter");
  await expect(backups).toContainText("Showing last confirmed status.", { timeout: 15_000 });
  await expect(button).toBeDisabled();
  recovered = true;
  await expect(backups).toContainText("Latest backup · Completed", { timeout: 15_000 });
  await page.reload();
  await expect(backups).toContainText("Latest backup · Completed");
  expect(submitted).toBe(1);
});
