import { test, expect } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./support/accessibility.js";
import { tabTo } from "./support/keyboard.js";
import { sessionPath, sessionSummary } from "./support/session.js";

for (const theme of ["light", "dark"] as const) {
  test(`Schedule on mobile with long labels (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((value) => localStorage.setItem("lace:admin-theme", value), theme);
    const title = "Release" + "x".repeat(90);
    await page.route(
      (url) => url.pathname.startsWith("/api/"),
      async (route) => {
        const { pathname, searchParams } = new URL(route.request().url());
        if (pathname === sessionPath)
          return route.fulfill({ json: sessionSummary({ role: "viewer", id: "viewer" }) });
        if (pathname === "/api/v1/admin/content-models")
          return route.fulfill({ json: { items: [] } });
        if (pathname === "/api/v1/admin/publication-schedules") {
          const now = "2027-01-02T12:05:00.000Z";
          const schedule = {
            requestedAt: "2027-01-02T12:00:00.000Z",
            scheduleId: "job",
            scheduler: { id: "publisher", displayName: "A".repeat(90) },
            ...(searchParams.get("view") === "results"
              ? { state: "published", revision: 4, targetVersion: 7, completedAt: now }
              : { state: "pending" }),
          };
          return route.fulfill({
            json: {
              now,
              intakeEnabled: false,
              items: [
                {
                  entryId: "entry",
                  version: "v",
                  modelKey: "posts",
                  modelLabel: "Posts".repeat(16),
                  title,
                  schedule,
                },
              ],
            },
          });
        }
        return route.fulfill({ status: 404, json: {} });
      },
    );
    await page.goto("/admin/schedule");
    await expect(page.getByText("Waiting for execution")).toBeVisible();
    await tabTo(page, page.getByRole("button", { name: "Open navigation" }));
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await tabTo(page, sheet.getByRole("link", { name: "Schedule" }));
    await page.keyboard.press("Enter");
    await expect(sheet).toBeHidden();
    for (const view of ["Scheduled", "Results"]) {
      await tabTo(page, page.getByRole("link", { name: view, exact: true }));
      await page.keyboard.press("Enter");
      await expect(
        page.getByText(view === "Scheduled" ? "Waiting for execution" : "Revision 4"),
      ).toBeVisible();
      await tabTo(page, page.getByRole("link", { name: title }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375,
      );
      await expectNoAccessibilityViolations(page, view);
    }
    await page.reload();
    await expect(page.getByText("Revision 4")).toBeVisible();
  });
}
