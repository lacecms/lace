import type { AdminContentEntryDto } from "@lacecms/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { userEvent, type UserEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  appointment,
  noSchedule,
  draftEntry,
  entryList,
  renderRoute,
  stubClient as client,
  staticSessionSource,
} from "../../../app/testing/index.js";
import { AdminClientError, type AdminClient } from "../../../shared/api/index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function scheduledClient(reason?: "published" | "unpublished") {
  const cancelPublicationSchedule = vi.fn();
  let reads = 0;
  const loadPublicationSchedule = vi.fn<AdminClient["loadPublicationSchedule"]>(async (id) => {
    if (id === "entry-copy") return noSchedule;
    if (reason && ++reads > 1)
      return {
        ...appointment,
        version: "next",
        schedule: {
          ...appointment.schedule,
          state: "cancelled",
          completedAt: appointment.now,
          reason,
        },
      };
    return appointment;
  });
  return { loadPublicationSchedule, cancelPublicationSchedule };
}
const admin = staticSessionSource({ id: "admin-1", role: "admin" });
const editor = staticSessionSource({ id: "editor-1", role: "editor" });

const publishedEntry: AdminContentEntryDto = {
  ...draftEntry,
  draft: { ...draftEntry.draft, revision: 4, slug: "draft-path", title: "Draft title" },
  published: {
    ...draftEntry.draft,
    id: "published-1",
    revision: 3,
    slug: "published-path",
    state: "published",
    title: "Published title",
  },
};

async function openEntryAction(user: UserEvent, name: string) {
  // Radix opens menus on pointer down; the keyboard path is deterministic in jsdom.
  screen.getByRole("button", { name: "Entry actions" }).focus();
  await user.keyboard("{Enter}");
  await user.click(await screen.findByRole("menuitem", { name }));
}

async function typeTitle(user: UserEvent, title: string) {
  const input = screen.getByRole("textbox", { name: "Title" });
  await user.clear(input);
  if (title.length > 0) await user.type(input, title);
}

test("save and publish saves first and then publishes the saved revision", async () => {
  const user = userEvent.setup();
  const saveDraft = vi.fn<AdminClient["saveDraft"]>(async (_id, input) => ({
    ...draftEntry,
    draft: { ...draftEntry.draft, revision: 3, title: input.title },
  }));
  const publishEntry = vi.fn<AdminClient["publishEntry"]>(async () => ({
    build: { status: "queued", targetVersion: 1 },
    entry: {
      ...draftEntry,
      draft: { ...draftEntry.draft, revision: 3, title: "Saved and live" },
      published: {
        ...draftEntry.draft,
        id: "pub-3",
        revision: 3,
        state: "published",
        title: "Saved and live",
      },
    },
    publication: "published",
  }));
  renderRoute("/content/posts/entry-1", admin, client({ publishEntry, saveDraft }));
  await screen.findByRole("heading", { name: "Edit posts" });
  expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
  await typeTitle(user, "Saved and live");
  await user.click(screen.getByRole("button", { name: "Save and publish" }));
  const dialog = screen.getByRole("dialog", { name: "Save and publish this entry?" });
  await user.click(within(dialog).getByRole("button", { name: "Save and publish" }));
  await waitFor(() => expect(publishEntry).toHaveBeenCalledTimes(1));
  expect(saveDraft).toHaveBeenCalledTimes(1);
  expect(saveDraft.mock.invocationCallOrder[0]!).toBeLessThan(
    publishEntry.mock.invocationCallOrder[0]!,
  );
  expect(publishEntry).toHaveBeenCalledWith(
    "entry-1",
    expect.objectContaining({ expectedRevision: 3, idempotencyKey: expect.any(String) }),
  );
  await waitFor(() =>
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Saved revision 3"),
  );
  expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
}, 15_000);

test("local validation stops save and publish before any request", async () => {
  const user = userEvent.setup();
  const saveDraft = vi.fn();
  const publishEntry = vi.fn();
  renderRoute("/content/posts/entry-1", admin, client({ publishEntry, saveDraft }));
  await screen.findByRole("heading", { name: "Edit posts" });
  await typeTitle(user, "");
  await user.click(screen.getByRole("button", { name: "Save and publish" }));
  await user.click(
    within(screen.getByRole("dialog", { name: "Save and publish this entry?" })).getByRole(
      "button",
      { name: "Save and publish" },
    ),
  );
  const summary = await screen.findByRole("heading", { name: "There is 1 problem to fix" });
  await waitFor(() => expect(summary.closest("section")).toHaveFocus());
  expect(saveDraft).not.toHaveBeenCalled();
  expect(publishEntry).not.toHaveBeenCalled();
});

test("a rejected save publishes nothing and keeps the unsaved values", async () => {
  const user = userEvent.setup();
  const publishEntry = vi.fn();
  const saveDraft = vi.fn(async () => {
    throw new AdminClientError({
      code: "VALIDATION_FAILED",
      issues: [{ code: "invalid_value", message: "Too long", path: "/title" }],
      message: "Invalid request",
      status: 422,
    });
  });
  renderRoute("/content/posts/entry-1", admin, client({ publishEntry, saveDraft }));
  await screen.findByRole("heading", { name: "Edit posts" });
  await typeTitle(user, "Rejected title");
  await user.click(screen.getByRole("button", { name: "Save and publish" }));
  await user.click(
    within(screen.getByRole("dialog", { name: "Save and publish this entry?" })).getByRole(
      "button",
      { name: "Save and publish" },
    ),
  );
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("aria-invalid", "true"),
  );
  expect(publishEntry).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Rejected title");
});

test.each([4, 5])(
  "unpublishing keeps unsaved values and follows the build (server draft revision: %i)",
  async (revision) => {
    const user = userEvent.setup();
    const unpublishEntry = vi.fn<AdminClient["unpublishEntry"]>(async () => ({
      build: { status: "queued", targetVersion: 6 },
      entry: {
        ...publishedEntry,
        draft: {
          ...publishedEntry.draft,
          revision,
          title: revision === 4 ? publishedEntry.draft.title : "Saved concurrently",
        },
        published: undefined,
      },
      unpublication: "unpublished",
    }));
    const scheduling = scheduledClient("unpublished");
    renderRoute(
      "/content/posts/entry-1",
      admin,
      client({
        ...scheduling,
        listBuilds: async () => ({ items: [] }),
        loadEntry: async () =>
          unpublishEntry.mock.calls.length
            ? (await unpublishEntry.mock.results[0]!.value).entry
            : publishedEntry,
        unpublishEntry,
      }),
    );
    await screen.findByRole("heading", { name: "Edit posts" });
    await typeTitle(user, "Unsaved title");
    await openEntryAction(user, "Unpublish");
    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      /cancels the scheduled publication/,
    );
    await user.click(
      within(await screen.findByRole("dialog", { name: "Unpublish this entry?" })).getByRole(
        "button",
        { name: "Unpublish" },
      ),
    );
    await waitFor(() =>
      expect(unpublishEntry).toHaveBeenCalledWith("entry-1", {
        expectedPublishedSnapshotId: "published-1",
        idempotencyKey: expect.any(String),
        linkImpact: { receipt: "receipt", acknowledgePublishedLinks: true },
      }),
    );
    expect(await screen.findByText("The entry was unpublished.")).toBeVisible();
    expect(scheduling.cancelPublicationSchedule).not.toHaveBeenCalled();
    const region = screen.getByRole("region", { name: "Publication status" });
    await waitFor(() => expect(region).toHaveTextContent("LiveNot published"));
    expect(
      await within(region).findByText(/^Unpublished\. Build for version 6/u),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Unsaved title");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(region).toHaveTextContent("DraftRevision 4");
    if (revision === 5)
      expect(
        await screen.findByRole("alert", { name: "Draft changed elsewhere" }),
      ).toBeInTheDocument();
    else
      expect(
        screen.queryByRole("alert", { name: "Draft changed elsewhere" }),
      ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Entry actions" })).toHaveFocus(),
    );
  },
);

test("reverting saved changes adopts the published version without publishing", async () => {
  const user = userEvent.setup();
  const publishEntry = vi.fn();
  const scheduling = scheduledClient();
  const revertEntry = vi.fn<AdminClient["revertEntry"]>(async () => ({
    ...publishedEntry,
    draft: {
      ...publishedEntry.draft,
      revision: 5,
      slug: "published-path",
      title: "Published title",
    },
    published: { ...publishedEntry.published!, revision: 5 },
  }));
  renderRoute(
    "/content/posts/entry-1",
    editor,
    client({ ...scheduling, loadEntry: async () => publishedEntry, publishEntry, revertEntry }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Draft title"),
  );
  await openEntryAction(user, "Revert to published");
  expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(/schedule stays active/);
  expect(screen.getByText("This discards:")).toBeVisible();
  await user.click(
    within(await screen.findByRole("dialog", { name: "Revert to published?" })).getByRole(
      "button",
      { name: "Revert to published" },
    ),
  );
  await waitFor(() => expect(revertEntry).toHaveBeenCalledWith("entry-1", 4));
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Published title"),
  );
  expect(screen.getByRole("textbox", { name: "Slug" })).toHaveValue("published-path");
  expect(scheduling.loadPublicationSchedule).toHaveBeenCalledTimes(2);
  expect(scheduling.cancelPublicationSchedule).not.toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "Publication status" })).toHaveTextContent(
    /^PublicationPublished/u,
  );
  expect(publishEntry).not.toHaveBeenCalled();
});

test("reverting only unsaved changes discards them locally", async () => {
  const user = userEvent.setup();
  const revertEntry = vi.fn();
  const scheduling = scheduledClient();
  const inSync = {
    ...publishedEntry,
    draft: { ...publishedEntry.draft, revision: 3 },
  };
  renderRoute(
    "/content/posts/entry-1",
    editor,
    client({ ...scheduling, loadEntry: async () => inSync, revertEntry }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await typeTitle(user, "Throwaway");
  await openEntryAction(user, "Revert to published");
  expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(/schedule stays active/);
  expect(screen.getByText("This discards:")).toBeVisible();
  await user.click(
    within(await screen.findByRole("dialog", { name: "Revert to published?" })).getByRole(
      "button",
      { name: "Revert to published" },
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Draft title"),
  );
  expect(revertEntry).not.toHaveBeenCalled();
  expect(scheduling.loadPublicationSchedule).toHaveBeenCalledTimes(2);
  expect(scheduling.cancelPublicationSchedule).not.toHaveBeenCalled();
  expect(screen.getByText(/^Saved revision 3/u)).toBeInTheDocument();
});

test("moving a dirty draft skips the discard prompt and Undo restores only the saved revision", async () => {
  const user = userEvent.setup();
  const scheduling = scheduledClient();
  const deleteEntry = vi.fn(async () => 17);
  const saveDraft = vi.fn();
  const restoreTrashEntry = vi.fn<AdminClient["restoreTrashEntry"]>(async () => ({
    entry: { ...draftEntry, model: { kind: "collection", key: "posts" } },
    warnings: [{ path: "/author", targetId: "missing", reason: "unavailable-reference" }],
  }));
  const router = renderRoute(
    "/content/posts/entry-1",
    editor,
    client({
      ...scheduling,
      deleteEntry,
      saveDraft,
      restoreTrashEntry,
      listEntries: async () => entryList([]),
    }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await typeTitle(user, "Unsaved title");
  await openEntryAction(user, "Move to trash");
  const dialog = await screen.findByRole("dialog", { name: "Move to trash?" });
  expect(dialog).toHaveAccessibleDescription(/“First post”.*unsaved changes will be lost/);
  expect(dialog).toHaveAccessibleDescription(/cancels the scheduled publication/);
  expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Move to trash" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/content/posts"));
  expect(scheduling.cancelPublicationSchedule).not.toHaveBeenCalled();
  expect(deleteEntry).toHaveBeenCalledWith("entry-1", 2, {
    receipt: "receipt",
    acknowledgePublishedLinks: true,
  });
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1, name: "posts" })).toHaveFocus(),
  );
  expect(saveDraft).not.toHaveBeenCalled();
  expect(await screen.findByText("Moved “First post” to trash.")).toBeInTheDocument();
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await screen.findByText(/Unavailable references at .*author/);
  expect(restoreTrashEntry).toHaveBeenCalledExactlyOnceWith("entry-1", 17);
  await user.click(screen.getByRole("button", { name: "Open entry" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/content/posts/entry-1"));
  expect(await screen.findByRole("textbox", { name: "Title" })).toHaveValue("First post");
});

test("a failed move and cancellation preserve local edits and return menu focus", async () => {
  const user = userEvent.setup();
  const deleteEntry = vi
    .fn()
    .mockRejectedValue(new AdminClientError({ status: 409, message: "Draft changed." }));
  renderRoute("/content/posts/entry-1", editor, client({ deleteEntry }));
  await screen.findByRole("heading", { name: "Edit posts" });
  await typeTitle(user, "Keep this");
  await openEntryAction(user, "Move to trash");
  const dialog = within(await screen.findByRole("dialog", { name: "Move to trash?" }));
  await user.click(dialog.getByRole("button", { name: "Move to trash" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("Draft changed.");
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Entry actions" })).toHaveFocus());
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Keep this");
  expect(screen.getByText(/Unsaved changes/)).toBeVisible();
  expect(deleteEntry).toHaveBeenCalledTimes(1);
});

test("duplicating opens the copy in the editor", async () => {
  const user = userEvent.setup();
  const copy = {
    ...draftEntry,
    draft: {
      ...draftEntry.draft,
      entryId: "entry-copy",
      id: "snapshot-copy",
      slug: undefined,
      title: "First post (copy)",
    },
    id: "entry-copy",
  } as AdminContentEntryDto;
  const duplicateEntry = vi.fn(async () => copy);
  const router = renderRoute(
    "/content/posts/entry-1",
    editor,
    client({
      ...scheduledClient(),
      duplicateEntry,
      loadEntry: async (id) => (id === "entry-copy" ? copy : draftEntry),
    }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await screen.findByText("Scheduled");
  await openEntryAction(user, "Duplicate");
  await screen.findByText("No publication scheduled");
  await waitFor(() => expect(router.state.location.pathname).toBe("/content/posts/entry-copy"));
  expect(duplicateEntry).toHaveBeenCalledWith("entry-1", 2);
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("First post (copy)"),
  );
});

test("viewers see no entry actions menu", async () => {
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "viewer-1", role: "viewer" }),
    client(),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  expect(screen.queryByRole("button", { name: "Entry actions" })).not.toBeInTheDocument();
});

test("saving a slugless collection entry sends no slug and ends clean", async () => {
  const user = userEvent.setup();
  const saveDraft = vi.fn<AdminClient["saveDraft"]>(async (_id, input) => ({
    ...draftEntry,
    draft: { ...draftEntry.draft, revision: 3, title: input.title },
  }));
  renderRoute("/content/posts/entry-1", editor, client({ saveDraft }));
  await screen.findByRole("heading", { name: "Edit posts" });
  await user.type(screen.getByRole("textbox", { name: "Title" }), " again");
  await user.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
  expect(saveDraft.mock.calls[0]![1]).not.toHaveProperty("slug");
  await waitFor(() =>
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Saved revision 3"),
  );
});

test("entry editor shows separate draft and publication facts without offering publish to editors", async () => {
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "editor-1", role: "editor" }),
    client({
      loadEntry: async () => ({
        ...draftEntry,
        draft: { ...draftEntry.draft, revision: 4, slug: "draft-post" },
        published: {
          ...draftEntry.draft,
          id: "published-1",
          revision: 3,
          slug: "published-post",
          state: "published" as const,
        },
      }),
    }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  const publication = screen.getByRole("region", { name: "Publication status" });
  expect(publication).toHaveTextContent("LiveRevision 3");
  expect(publication).toHaveTextContent("DraftRevision 4");
  expect(publication).toHaveTextContent("Last editededitor@lace.test");
  expect(publication).toHaveTextContent("/posts/published-post");
  expect(publication).toHaveTextContent("No build requested from this editor.");
  expect(publication).not.toHaveTextContent("editor-1");
  expect(publication).not.toHaveTextContent("2026-09-20T00:00:00.000Z");
  expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
});

test("admin confirms publication and sees an independent pending-build outcome", async () => {
  const user = userEvent.setup();
  const publishEntry = vi.fn(async () => ({
    build: { status: "queued" as const, targetVersion: 1 },
    entry: {
      ...draftEntry,
      published: { ...draftEntry.draft, id: "published-1", state: "published" as const },
    },
    publication: "published" as const,
  }));
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "admin-1", role: "admin" }),
    client({ publishEntry }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await user.click(screen.getByRole("button", { name: "Publish" }));
  const dialog = screen.getByRole("dialog", { name: "Publish this entry?" });
  await user.click(within(dialog).getByRole("button", { name: "Confirm publication" }));
  await waitFor(() => expect(publishEntry).toHaveBeenCalledTimes(1));
  expect(publishEntry).toHaveBeenCalledWith(
    "entry-1",
    expect.objectContaining({ expectedRevision: 2, idempotencyKey: expect.any(String) }),
  );
  expect(
    await screen.findByText("Published. Build for version 1 is queued and not yet recorded."),
  ).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Publication status" })).toHaveTextContent("Published");
});

test("publish retries an uncertain network outcome with the same attempt key", async () => {
  const user = userEvent.setup();
  const publishEntry = vi
    .fn()
    .mockRejectedValueOnce(new AdminClientError({ message: "The Lace API could not be reached." }))
    .mockResolvedValueOnce({
      build: { status: "queued" as const, targetVersion: 1 },
      entry: draftEntry,
      publication: "published" as const,
    });
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "admin-1", role: "admin" }),
    client({ publishEntry }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await user.click(screen.getByRole("button", { name: "Publish" }));
  await user.click(
    within(screen.getByRole("dialog", { name: "Publish this entry?" })).getByRole("button", {
      name: "Confirm publication",
    }),
  );
  await screen.findByRole("button", { name: "Retry publish" });
  await user.click(screen.getByRole("button", { name: "Retry publish" }));
  await waitFor(() => expect(publishEntry).toHaveBeenCalledTimes(2));
  expect(publishEntry.mock.calls[1]![1]).toEqual(publishEntry.mock.calls[0]![1]);
  expect(
    await screen.findByText("Published. Build for version 1 is queued and not yet recorded."),
  ).toBeInTheDocument();
});

test("a publish revision conflict leaves the loaded form available for explicit recovery", async () => {
  const user = userEvent.setup();
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "admin-1", role: "admin" }),
    client({
      publishEntry: async () => {
        throw new AdminClientError({
          code: "CONTENT_REVISION_CONFLICT",
          message: "The draft was modified by another request.",
          status: 409,
        });
      },
    }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await user.click(screen.getByRole("button", { name: "Publish" }));
  await user.click(
    within(screen.getByRole("dialog", { name: "Publish this entry?" })).getByRole("button", {
      name: "Confirm publication",
    }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Draft changed elsewhere");
  expect(screen.getByLabelText("Title")).toHaveValue("First post");
});

test("an admin can cancel the publish confirmation without publishing", async () => {
  const user = userEvent.setup();
  const publishEntry = vi.fn();
  renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "admin-1", role: "admin" }),
    client({ publishEntry }),
  );
  await screen.findByRole("heading", { name: "Edit posts" });
  await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Publish" }));
  const dialog = screen.getByRole("dialog", { name: "Publish this entry?" });
  expect(dialog).toHaveTextContent("Draft revision 2 becomes the public version");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(publishEntry).not.toHaveBeenCalled();
});

test.each(["button", "shortcut"])(
  "scheduled saves warn a writer before using the %s",
  async (method) => {
    const user = userEvent.setup();
    const scheduling = scheduledClient();
    const saveDraft = vi.fn(async () => ({
      ...publishedEntry,
      draft: { ...publishedEntry.draft, revision: 5 },
    }));
    renderRoute(
      "/content/posts/entry-1",
      editor,
      client({ ...scheduling, loadEntry: async () => publishedEntry, saveDraft }),
    );
    await screen.findByText("Scheduled");
    await user.type(screen.getByLabelText("Title"), "!");
    const save = screen.getByRole("button", { name: "Save draft" });
    expect(save).toHaveAccessibleDescription(/later saves automatically/);
    expect(screen.queryByRole("button", { name: /publish|schedule|change time/i })).toBeNull();
    if (method === "button") await user.click(save);
    else await user.keyboard("{Control>}s{/Control}");
    await screen.findByText("Saved revision 5");
    expect(scheduling.loadPublicationSchedule).toHaveBeenCalledTimes(2);
    expect(scheduling.cancelPublicationSchedule).not.toHaveBeenCalled();
    expect(screen.getByText("Scheduled")).toBeVisible();
    expect(screen.getByRole("region", { name: "Publication status" })).toHaveTextContent(
      "LiveRevision 3",
    );
  },
);
test("publishing now displays automatic cancellation alongside local dispatch", async () => {
  const user = userEvent.setup();
  const scheduling = scheduledClient();
  const published = { ...publishedEntry, published: { ...publishedEntry.published!, revision: 4 } };
  renderRoute(
    "/content/posts/entry-1",
    admin,
    client({
      ...scheduling,
      loadEntry: vi.fn().mockResolvedValueOnce(publishedEntry).mockResolvedValue(published),
      publishEntry: async () => {
        scheduling.loadPublicationSchedule.mockResolvedValue({
          ...appointment,
          version: "after",
          schedule: {
            ...appointment.schedule,
            state: "cancelled",
            reason: "published",
            completedAt: appointment.now,
          },
        });
        return {
          build: { status: "queued", targetVersion: 12 },
          entry: published,
          publication: "published",
        };
      },
    }),
  );
  await screen.findByText("Scheduled");
  await user.click(screen.getByRole("button", { name: "Publish" }));
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
    /cancels the scheduled publication/,
  );
  await user.click(screen.getByText("Confirm publication"));
  await screen.findByText("Published immediately.");
  expect(await screen.findByText(/Build for version 12/)).toBeVisible();
  expect(scheduling.cancelPublicationSchedule).not.toHaveBeenCalled();
});
