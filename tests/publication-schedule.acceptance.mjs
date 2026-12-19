import { withLiveSite, schedule, save, pendingBuilds } from "./support/schedule-browser.mjs";
import { tabTo } from "../apps/admin/e2e/support/keyboard.ts";
import { expectNoAccessibilityViolations } from "../apps/admin/e2e/support/accessibility.ts";
import { expect, test } from "vitest";
import { openProductRuntime } from "./support/cross-runtime-fixture.mjs";
import {
  scheduleControl,
  createPost,
  reserve,
  schedulePath,
  json,
  paused,
} from "./support/scheduled-publication.mjs";

const backends = ["node", "worker"];
test.each(backends)("SP6 %s discovers and consumes only eligible appointments", async (kind) => {
  const control = scheduleControl();
  const f = await openProductRuntime(kind, control.options);
  try {
    const post = await createPost(f, "Scheduled article", "scheduled");
    const { schedule } = await reserve(f, post.id, control.now() + 60000);
    await control.tick(f);
    control.advance(60000);
    await control.tick(f, [schedule.scheduleId]);
    expect((await json(f, schedulePath(post.id))).schedule).toMatchObject({
      state: "published",
      revision: 1,
    });
    await f.restart({ scheduling: paused });
    expect((await json(f, schedulePath(post.id))).intakeEnabled).toBe(false);
    await control.tick(f);
  } finally {
    await f.close();
  }
});

test.each(backends)(
  "SP6 %s publishes the latest saved revision with both tabs closed",
  async (kind) => {
    await withLiveSite(
      kind,
      async ({ control, f, id, open, build, built, checkPublic, version }) => {
        const publisher = await open();
        await save(publisher, id, "Scheduled draft");
        const job = await schedule(publisher, id, control.now() + 120000);
        await publisher.context().close();
        const writer = await open("editor");
        await save(writer, id, "Later writer value");
        await writer.context().close();
        control.advance(119999);
        await control.tick(f);
        await checkPublic("Original release", version);
        expect(await pendingBuilds(f)).toEqual([]);
        expect(await build(version, "before")).toContain("Original release");
        control.advance(10001);
        const [body] = await control.tick(f, [job.scheduleId]);
        const receipt = await json(f, schedulePath(id));
        expect(receipt.schedule).toMatchObject({
          ...job,
          state: "published",
          revision: 3,
          targetVersion: version + 1,
          completedAt: new Date(control.now()).toISOString(),
        });
        const work = await pendingBuilds(f);
        expect(work).toEqual([{ id: expect.any(String), version: version + 1 }]);
        if (body) await control.deliver(f, body);
        else await control.tick(f);
        expect(await pendingBuilds(f)).toEqual(work);
        expect(await json(f, schedulePath(id))).toEqual(receipt);
        await checkPublic("Later writer value", version + 1);
        const reader = await open("viewer");
        await reader.goto("/admin/schedule");
        await reader.getByText("No scheduled publications").waitFor();
        await reader.getByRole("link", { name: "Results" }).click();
        const list = reader.getByRole("list", { name: "Publication schedule" });
        await list.getByText("Later writer value").waitFor();
        for (const label of ["Published", "Revision 3", `Target version ${version + 1}`])
          await list.getByText(label, { exact: true }).waitFor();
        for (const [label, iso] of [
          ["Requested for", job.requestedAt],
          ["Completed", receipt.schedule.completedAt],
        ]) {
          const local = await list.getByText(new RegExp("^" + label)).innerText();
          expect(local).toContain(iso.slice(11, iso === job.requestedAt ? 16 : 19));
          expect(local).toContain("UTC+00:00");
        }
        await reader.getByText(/Open the entry to check site delivery/).waitFor();
        expect(built).toHaveLength(1);
        await f.dispatch();
        expect(built).toHaveLength(2);
        expect(built.at(-1)).toMatchObject({
          version: version + 1,
          html: expect.stringContaining("Later writer value"),
        });
        expect(built.at(-1).html).not.toContain("Original release");
        expect((await json(f, "site-builds")).items).toContainEqual(
          expect.objectContaining({
            id: work[0].id,
            targetVersion: version + 1,
            status: "succeeded",
          }),
        );
      },
    );
  },
);

test.each(backends)(
  "SP6 %s rejects invalid drafts and lost authority and preserves cancellation",
  async (kind) => {
    await withLiveSite(kind, async ({ control, f, open, checkPublic, version, built }) => {
      const when = control.now() + 120000;
      const publisher = await open();
      const invalid = await createPost(f, "Invalid later", "invalid");
      const cancelled = await createPost(f, "Cancelled before due", "cancel");
      const demoted = await createPost(f, "No authority", "demoted");
      const bad = await schedule(publisher, invalid.id, when);
      const update = (expectedRevision, fields) =>
        json(f, "entries/" + invalid.id + "/draft", {
          cookie: f.cookies.editor,
          method: "PUT",
          json: { expectedRevision, title: "Invalid later", slug: "invalid", blocks: [], fields },
        });
      await update(1, {});
      const cancelledJob = await schedule(publisher, cancelled.id, when);
      await publisher.getByRole("button", { name: "Cancel schedule" }).click();
      await publisher.getByRole("button", { name: "Confirm cancellation" }).click();
      await publisher.getByText("Cancelled by a publisher.").waitFor();
      const editor = (await json(f, "users")).items.find((user) => user.role === "editor");
      const change = (role) => json(f, "users/" + editor.id, { method: "PATCH", json: { role } });
      await change("admin");
      f.cookies.editor = await f.login("editor");
      const other = await open("editor");
      const lost = await schedule(other, demoted.id, when);
      await other.context().close();
      await change("editor");
      control.advance(120000);
      await control.tick(f, [bad.scheduleId, lost.scheduleId]);
      if (kind === "worker")
        await control.deliver(f, {
          type: "publication-schedule",
          version: 1,
          scheduleId: cancelledJob.scheduleId,
        });
      const results = async () =>
        (await json(f, "publication-schedules?view=results")).items.map((item) => item.schedule);
      const terminal = await results();
      expect(terminal).toHaveLength(3);
      for (const [job, state, reason] of [
        [bad, "failed", "invalid_draft"],
        [lost, "failed", "authority_lost"],
        [cancelledJob, "cancelled", "manual"],
      ]) {
        expect(terminal).toContainEqual(expect.objectContaining({ ...job, state, reason }));
      }
      await publisher.goto("/admin/schedule?view=results");
      for (const reason of [
        "The saved draft failed validation.",
        "The scheduler can no longer publish.",
        "Cancelled by a publisher.",
      ])
        await publisher.getByText(reason).waitFor();
      await update(2, invalid.draft.fields);
      await change("admin");
      control.advance(60000);
      await control.tick(f);
      expect(await results()).toEqual(terminal);
      expect(await pendingBuilds(f)).toEqual([]);
      expect(built).toHaveLength(1);
      await checkPublic("Original release", version);
    });
  },
);

test.each(backends)("SP6 %s separates failed builds from follow-up publication", async (kind) => {
  await withLiveSite(
    kind,
    async ({ control, f, id, open, checkPublic, version, mode, lastOutput }) => {
      const page = await open();
      const original = await lastOutput();
      await save(page, id, "First CMS update");
      const first = await schedule(page, id, control.now() + 60000);
      control.advance(60000);
      await control.tick(f, [first.scheduleId]);
      const receipt = await json(f, schedulePath(id));
      expect(receipt.schedule).toMatchObject({
        state: "published",
        revision: 2,
        targetVersion: version + 1,
      });
      const [event] = await pendingBuilds(f);
      mode.fail = true;
      for (let attempt = 0; attempt < 8; attempt++) await f.dispatch();
      expect(await json(f, "site-builds/" + event.id)).toMatchObject({
        status: "failed",
        error: "build_failed",
      });
      expect(await json(f, schedulePath(id))).toEqual(receipt);
      await checkPublic("First CMS update", version + 1);
      expect(await lastOutput()).toEqual(original);
      await page.goto("/admin/schedule?view=results");
      await page.getByText("Published", { exact: true }).waitFor();
      await page.getByRole("link", { name: "First CMS update" }).click();
      await page.getByText(new RegExp("version " + (version + 1) + " failed")).waitFor();
      await save(page, id, "Follow-up release");
      const next = await schedule(page, id, control.now() + 60000);
      expect(next.scheduleId).not.toEqual(first.scheduleId);
      await page.goto("/admin/schedule?view=results");
      await page.getByText("No results yet").waitFor();
      await page.getByRole("link", { name: "Scheduled", exact: true }).click();
      await page.getByRole("link", { name: "Follow-up release" }).waitFor();
      expect((await json(f, "publication-schedules")).items.map((item) => item.schedule)).toEqual([
        next,
      ]);
      await checkPublic("First CMS update", version + 1);
      expect(await pendingBuilds(f)).toEqual([]);
      mode.fail = false;
      control.advance(60000);
      await control.tick(f, [next.scheduleId]);
      await f.dispatch();
      await checkPublic("Follow-up release", version + 2);
      expect(await lastOutput()).toContain("Follow-up release");
    },
  );
});

test.each(backends)("SP6 %s keyboard and accessibility in both themes", async (kind) => {
  await withLiveSite(kind, async ({ control, f, open }) => {
    for (const [theme, width] of [
      ["light", 1280],
      ["dark", 375],
    ]) {
      const setup = async (role) => {
        const page = await open(role);
        await page.setViewportSize({ width, height: 812 });
        await page.addInitScript((value) => localStorage.setItem("lace:admin-theme", value), theme);
        return page;
      };
      const audit = async (page, screen) => {
        expect(await page.locator("html").getAttribute("data-theme")).toBe(theme);
        await expectNoAccessibilityViolations(page, kind + " " + theme + " " + screen);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
      };
      const post = await createPost(f, "Story " + theme, "story-" + theme);
      const pub = await setup("admin");
      await schedule(pub, post.id, control.now() + 120000, () => audit(pub, "confirmation"));
      await pub.getByRole("button", { name: "Cancel schedule" }).click();
      await pub.getByRole("button", { name: "Confirm cancellation" }).click();
      await pub.getByText("Cancelled by a publisher.").waitFor();
      await pub.context().close();
      const upcoming = await createPost(f, "Upcoming " + theme, "upcoming-" + theme);
      await reserve(f, upcoming.id, control.now() + 60000);
      const reader = await setup("viewer");
      const activate = async (locator) => {
        await locator.waitFor();
        await tabTo(reader, locator);
        await reader.keyboard.press("Enter");
      };
      const link = (name) => reader.getByRole("link", { name, exact: true });
      await reader.goto("/admin/content");
      if (width === 375) await activate(reader.getByRole("button", { name: "Open navigation" }));
      await activate(link("Schedule"));
      await link("Upcoming " + theme).waitFor();
      await audit(reader, "Scheduled");
      await activate(link("Results"));
      await link("Story " + theme).waitFor();
      await audit(reader, "Results");
      await activate(link("Story " + theme));
      await reader.getByText("Cancelled by a publisher.").waitFor();
      expect(
        await reader
          .getByRole("button", {
            name: /^(publish|unpublish|save and publish|cancel schedule|change time|save draft)$/i,
          })
          .count(),
      ).toBe(0);
      await reader.context().close();
    }
  });
});
