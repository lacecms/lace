import type { MediaDetailDto, MediaMetadataDto } from "@lacecms/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  mediaItem,
  renderInRouter,
  sessionFor,
  stubClient,
  type SessionSeed,
} from "../../../app/testing/index.js";
import { can } from "../../../entities/session/index.js";
import { AdminClientError, type AdminClient } from "../../../shared/api/index.js";
import { MediaDetailsPanel } from "./index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const usedItem: MediaMetadataDto = { ...mediaItem, height: 600, usageCount: 1, width: 800 };

const usage: MediaDetailDto["usage"] = [
  {
    entryId: "entry-9",
    locations: [
      {
        blockKey: "block-1",
        blockType: "hero",
        field: "image",
        source: "block",
        states: ["draft"],
      },
    ],
    modelKey: "home",
    status: "changed",
    title: "Launch",
  },
];

function mount({
  client = {},
  item = usedItem,
  onChanged = vi.fn(),
  returnFocus = vi.fn(),
  session = { id: "editor-1", role: "editor" },
}: {
  readonly client?: Partial<AdminClient>;
  readonly item?: MediaMetadataDto;
  readonly onChanged?: (item: MediaMetadataDto) => void;
  readonly returnFocus?: () => void;
  readonly session?: SessionSeed;
} = {}) {
  const onClose = vi.fn();
  renderInRouter(
    <MediaDetailsPanel
      canWrite={can(sessionFor(session), "media:write")}
      item={item}
      onChanged={onChanged}
      onClose={onClose}
      returnFocus={returnFocus}
    />,
    {
      client: stubClient({ getMedia: async () => ({ ...item, usage }), ...client }),
      session,
    },
  );
  return { onClose, returnFocus };
}

function usageEntry(
  title: string,
  states: readonly ("draft" | "published")[],
  entryId = `entry-${title}`,
): MediaDetailDto["usage"][number] {
  return {
    entryId,
    locations: [
      {
        blockKey: "block-1",
        blockType: "hero",
        field: "image",
        source: "block",
        states: [...states],
      },
    ],
    modelKey: "home",
    status: "changed",
    title,
  };
}

test("shows facts and usage with entry links, and offers detaching deletion of draft-only media", async () => {
  mount();
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  await waitFor(() => expect(panel).toHaveFocus());
  expect(within(panel).getByRole("img", { name: "Preview of cover.png" })).toHaveAttribute(
    "src",
    "/api/v1/admin/media/media-1/preview",
  );
  expect(panel).toHaveTextContent("Dimensions800 × 600 px");
  expect(panel).toHaveTextContent("Size12 B");
  expect(panel).toHaveTextContent("Uploaded byeditor@lace.test");
  expect(panel).not.toHaveTextContent("editor-1");
  const link = await within(panel).findByRole("link", { name: "Launch" });
  expect(link).toHaveAttribute("href", "/content/home/entry-9");
  expect(panel).toHaveTextContent("Hero block · Image field · Draft");
  expect(panel).not.toHaveTextContent("block-1");
  expect(panel).toHaveTextContent("Only drafts use this media.");
  expect(within(panel).getByRole("button", { name: "Delete media" })).toBeEnabled();
});

test("draft-only usage is detached and deleted after a confirmation naming the drafts", async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  const twoDrafts = [usageEntry("Hello", ["draft"]), usageEntry("About", ["draft"])];
  const plan = {
    state: "drafts",
    drafts: twoDrafts.map((d) => ({ entryId: d.entryId, expectedRevision: 1 })),
  };
  const detachMedia = vi
    .fn()
    .mockResolvedValueOnce(plan)
    .mockRejectedValueOnce(
      new AdminClientError({ code: "MEDIA_IN_USE", message: "In use.", status: 409 }),
    )
    .mockResolvedValueOnce(plan)
    .mockResolvedValueOnce({ state: "entry-complete", entryId: twoDrafts[0]!.entryId })
    .mockResolvedValueOnce({ state: "entry-complete", entryId: twoDrafts[1]!.entryId })
    .mockResolvedValueOnce({ ...usedItem, status: "deleting", usageCount: 0 });
  mount({
    client: {
      detachMedia,
      getMedia: async () => ({ ...usedItem, usage: twoDrafts, usageCount: 2 }),
    },
    onChanged,
  });
  expect(await screen.findByText(/Only drafts use this media\./)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Delete media" }));
  const confirm = await screen.findByRole("dialog", { name: "Delete cover.png?" });
  const drafts = within(confirm).getByRole("list", { name: "Drafts that lose this media" });
  expect(
    within(drafts)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Hello", "About"]);
  expect(confirm).toHaveTextContent("published versions are not changed");
  expect(confirm).toHaveTextContent("A required field left empty blocks publishing");
  expect(confirm).toHaveTextContent("has to reload it before saving");
  const submit = within(confirm).getByRole("button", { name: "Remove from drafts and delete" });
  await user.click(submit);
  expect(
    await within(confirm).findByText(/Some drafts may already have changed\./),
  ).toBeInTheDocument();
  expect(onChanged).not.toHaveBeenCalled();
  await user.click(submit);
  await waitFor(() =>
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ status: "deleting" })),
  );
  expect(detachMedia).toHaveBeenLastCalledWith("media-1", "finish");
});

test("published usage withholds deletion and says whether publishing releases the media", async () => {
  mount({
    client: {
      getMedia: async () => ({
        ...usedItem,
        usage: [usageEntry("Launch", ["published"]), usageEntry("About", ["draft", "published"])],
        tags: [],
        usageCount: 2,
      }),
    },
  });
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  const list = await within(panel).findByRole("list", {
    name: "Published entries using this media",
  });
  const [launch, about] = within(list).getAllByRole("listitem");
  expect(launch).toHaveTextContent("Publish or unpublish the entry to release it.");
  expect(within(launch!).getByRole("link", { name: "Launch" })).toHaveAttribute(
    "href",
    "/content/home/entry-Launch",
  );
  expect(about).toHaveTextContent("remove the media from the draft, then publish the entry");
  expect(within(panel).getByRole("button", { name: "Delete media" })).toBeDisabled();
});

test("truncated or loading usage withholds deletion", async () => {
  mount({
    client: {
      getMedia: async () => ({
        ...usedItem,
        usage: [usageEntry("Hello", ["draft"])],
        tags: [],
        usageCount: 60,
      }),
    },
  });
  expect(
    await screen.findByText(/More entries use this media than can be changed at once/),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete media" })).toBeDisabled();
});

test("deletion of used media waits for its usage", async () => {
  mount({ client: { getMedia: () => new Promise(() => {}) } });
  expect(
    await screen.findByText("Deletion is available once the usage of this media has loaded."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete media" })).toBeDisabled();
});

test("reports truncated usage and usage failures without claiming the item is unused", async () => {
  mount({
    client: {
      getMedia: async () => ({ ...usedItem, usage, usageCount: 60 }),
    },
  });
  expect(
    await screen.findByText("Used by 60 entries; only the 1 most recently edited are shown."),
  ).toBeInTheDocument();
});

test("a usage failure is shown as an error", async () => {
  mount({
    client: {
      getMedia: async () => {
        throw new AdminClientError({ message: "Usage failed" });
      },
    },
  });
  expect(await screen.findByText("Usage could not be loaded")).toBeInTheDocument();
  expect(screen.getByText("Usage failed")).toBeInTheDocument();
  expect(screen.queryByText("Not used by any entry.")).not.toBeInTheDocument();
});

test("copies the public URL and reports clipboard failures", async () => {
  const user = userEvent.setup();
  const writeText = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("denied"));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  mount();
  await user.click(await screen.findByRole("button", { name: "Copy URL" }));
  expect(writeText).toHaveBeenCalledWith("https://lace.test/api/v1/public/media/media-1");
  expect(await screen.findByText("URL copied.")).toHaveAttribute("role", "status");
  await user.click(screen.getByRole("button", { name: "Copy URL" }));
  expect(await screen.findByText(/could not be copied/)).toBeInTheDocument();
  expect(screen.getByText(/only once published content uses it/)).toBeInTheDocument();
});

test("unused active media can be deleted after confirmation", async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  const unused = { ...mediaItem, usageCount: 0 };
  const deleteMedia = vi.fn(async () => ({ ...unused, status: "deleting" as const }));
  mount({
    client: { deleteMedia, getMedia: async () => ({ ...unused, usage: [] }) },
    item: unused,
    onChanged,
  });
  expect(await screen.findByText("Not used by any entry.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Delete media" }));
  const confirm = await screen.findByRole("dialog", { name: "Delete cover.png?" });
  await user.click(within(confirm).getByRole("button", { name: "Delete media" }));
  await waitFor(() =>
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ status: "deleting" })),
  );
});

test("failed deletions retry and pending deletions offer no action", async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  const failed = { ...mediaItem, status: "delete_failed" as const };
  const retryMediaDeletion = vi.fn(async () => ({ ...failed, status: "deleting" as const }));
  mount({ client: { retryMediaDeletion }, item: failed, onChanged });
  await user.click(await screen.findByRole("button", { name: "Retry deletion" }));
  await waitFor(() => expect(retryMediaDeletion).toHaveBeenCalledWith("media-1"));
  expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ status: "deleting" }));
});

test("viewers see no deletion controls and Escape requests closing", async () => {
  const user = userEvent.setup();
  const { onClose } = mount({ session: { id: "viewer-1", role: "viewer" } });
  await screen.findByRole("dialog", { name: "cover.png" });
  expect(screen.queryByRole("button", { name: "Delete media" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Deletion" })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalled();
});

const describedItem: MediaMetadataDto = {
  ...usedItem,
  alt: "Red bicycle",
  caption: "A bike\non a hill",
  focalPoint: { x: 0.25, y: 0.75 },
};

test("writers edit the description of active media and the saved item is reported", async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  const saved = { ...describedItem, alt: "Blue bicycle", updatedAt: "2026-09-20T00:00:09.000Z" };
  const updateMediaMetadata = vi.fn(async () => ({
    build: { status: "queued" as const, targetVersion: 3 },
    media: saved,
  }));
  mount({
    client: { getMedia: async () => ({ ...describedItem, usage }), updateMediaMetadata },
    item: describedItem,
    onChanged,
  });
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  const alt = await within(panel).findByLabelText("Alt text");
  expect(alt).toHaveValue("Red bicycle");
  expect(within(panel).getByLabelText("Caption")).toHaveValue("A bike\non a hill");
  expect(within(panel).getByRole("slider", { name: "Focal point" })).toHaveAttribute(
    "aria-valuetext",
    "25% from left, 75% from top",
  );
  await user.clear(alt);
  await user.type(alt, "Blue bicycle");
  await user.click(within(panel).getByRole("button", { name: "Save" }));
  expect(
    await within(panel).findByText(
      "Metadata saved. A site build was requested so published pages use it.",
    ),
  ).toBeInTheDocument();
  expect(updateMediaMetadata).toHaveBeenCalledWith(
    describedItem.id,
    { alt: "Blue bicycle" },
    describedItem.updatedAt,
  );
  expect(onChanged).toHaveBeenCalledWith(saved);
});

test("viewers see the description read-only", async () => {
  const item = { ...describedItem, tags: ["cover"] };
  mount({
    client: { getMedia: async () => ({ ...item, usage }) },
    item,
    session: { id: "viewer-1", role: "viewer" },
  });
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  expect(panel).toHaveTextContent("Alt textRed bicycle");
  expect(panel).toHaveTextContent("Tagscover");
  expect(within(panel).queryByRole("combobox", { name: "Tags" })).toBeNull();
  expect(within(panel).queryByRole("button", { name: "Remove tag cover" })).toBeNull();
  expect(panel).toHaveTextContent("Focal point: 25% from left, 75% from top");
  expect(within(panel).queryByLabelText("Alt text")).toBeNull();
  expect(within(panel).queryByLabelText("Caption")).toBeNull();
  expect(within(panel).queryByRole("slider")).toBeNull();
  expect(within(panel).queryByRole("button", { name: "Save" })).toBeNull();
});

test("an item pending deletion without alt text is read-only and warns", async () => {
  const { alt: _alt, ...withoutAlt } = describedItem;
  const deleting = { ...withoutAlt, status: "deleting" as const };
  mount({ client: { getMedia: async () => ({ ...deleting, usage }) }, item: deleting });
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  expect(panel).toHaveTextContent("Alt textNone");
  expect(panel).toHaveTextContent("TagsNone");
  expect(within(panel).queryByRole("combobox", { name: "Tags" })).toBeNull();
  expect(within(panel).getByText(/has no alt text/)).toBeInTheDocument();
  expect(within(panel).queryByLabelText("Alt text")).toBeNull();
});

test("closing with unsaved metadata asks first and keeping the edits leaves the panel open", async () => {
  const user = userEvent.setup();
  const { onClose } = mount({ item: describedItem });
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  await user.type(await within(panel).findByLabelText("Alt text"), "!");
  await user.keyboard("{Escape}");
  const confirm = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  await user.click(within(confirm).getByRole("button", { name: "Keep editing" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Discard unsaved changes?" })).toBeNull(),
  );
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Alt text")).toHaveValue("Red bicycle!");
  await waitFor(() => expect(screen.getByRole("dialog", { name: "cover.png" })).toHaveFocus());

  await user.keyboard("{Escape}");
  await user.click(
    within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole(
      "button",
      { name: "Discard changes" },
    ),
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("a clean panel closes without asking", async () => {
  const user = userEvent.setup();
  const { onClose } = mount({ item: describedItem });
  await within(await screen.findByRole("dialog", { name: "cover.png" })).findByLabelText(
    "Alt text",
  );
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog", { name: "Discard unsaved changes?" })).toBeNull();
});

test("Escape in open tag suggestions keeps the panel open; unsaved tags ask before closing", async () => {
  const user = userEvent.setup();
  const { onClose } = mount({
    client: { listMediaTags: async () => ({ items: [{ count: 4, tag: "travel" }] }) },
    item: describedItem,
  });
  const panel = await screen.findByRole("dialog", { name: "cover.png" });
  const input = await within(panel).findByRole("combobox", { name: "Tags" });
  await user.click(input);
  await within(panel).findByRole("option", { name: "travel, 4 items" });
  await user.keyboard("{Escape}");
  expect(input).toHaveAttribute("aria-expanded", "false");
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog", { name: "Discard unsaved changes?" })).toBeNull();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(within(panel).getByRole("button", { name: "Remove tag travel" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  const confirm = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  expect(confirm).toHaveTextContent("The alt text, caption, focal point, or tag changes");
  await user.click(within(confirm).getByRole("button", { name: "Keep editing" }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Remove tag travel" })).toBeInTheDocument();
});

const retainedOwner = {
  ...usageEntry("Private story", ["draft"], "inactive"),
  modelKey: "posts",
  status: "draft" as const,
  inTrash: true as const,
};

test("a retained owner blocks both ordinary deletion and detachment, even for an administrator", async () => {
  const deleteMedia = vi.fn();
  const detachMedia = vi.fn();
  mount({
    session: { id: "admin", role: "admin" },
    client: {
      deleteMedia,
      detachMedia,
      getMedia: async () => ({ ...usedItem, usageCount: 2, usage: [...usage, retainedOwner] }),
    },
  });
  const marker = await screen.findByText("In trash");
  const owner = within(marker.closest("li")!);
  expect(owner.getByText("Private story")).toBeVisible();
  expect(owner.getByText("Hero block · Image field · Draft")).toBeVisible();
  expect(owner.queryByRole("link")).toBeNull();
  expect(screen.getByRole("link", { name: "Launch" })).toHaveAttribute(
    "href",
    "/content/home/entry-9",
  );
  expect(screen.getByText(/Restore those entries.*permanently delete/)).toBeVisible();
  const button = screen.getByRole("button", { name: "Delete media" });
  expect(button).toBeDisabled();
  await userEvent.click(button);
  expect(deleteMedia).not.toHaveBeenCalled();
  expect(detachMedia).not.toHaveBeenCalled();
});

test.each([true, false])(
  "viewers see protected counts without hidden titles, locations, links or an unused claim (redacted %s)",
  async (redacted) => {
    mount({
      session: { id: "reader", role: "viewer" },
      client: { getMedia: async () => ({ ...usedItem, usage: redacted ? [] : [retainedOwner] }) },
    });
    expect(
      await screen.findByText("Used by 1 entry. Some usage details are unavailable."),
    ).toBeVisible();
    expect(document.body).not.toHaveTextContent(
      /Not used|Private story|In trash|Hero block|inactive/,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete media" })).toBeNull();
  },
);
