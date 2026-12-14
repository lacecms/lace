import {
  actorId,
  contentEntryId,
  contentModelKey,
  contentSnapshotId,
  unixMilliseconds,
} from "@lacecms/domain";
import type { Actor, ContentEntry } from "@lacecms/domain";
import type { TrashCommandPort, TrashReadPort } from "../ports/entry-trash.js";
import { expect, test, vi } from "vitest";
import { EntryTrashUseCases } from "./entry-trash.js";

const admin = { id: actorId("admin"), role: "admin" } as const;
const editor = { id: actorId("editor"), role: "editor" } as const;
const viewer = { id: actorId("viewer"), role: "viewer" } as const;
const entryId = contentEntryId("entry");
const publishedId = contentSnapshotId("routed-or-route-less-publication");
const revision = { entryId, expectedRevision: 8 };
const now = unixMilliseconds(Date.parse("2026-10-24T20:00:00.000Z"));

function fixture(retentionDays: number | null = 7, time = now) {
  const load =
    vi.fn<(input: { readonly entryId: ContentEntry["id"] }) => Promise<ContentEntry | null>>();
  const trash = {
    listTrash: vi.fn<TrashReadPort["listTrash"]>().mockResolvedValue({ items: [], total: 0 }),
    moveToTrash: vi.fn<TrashCommandPort["moveToTrash"]>(),
    restoreTrashEntry: vi.fn<TrashCommandPort["restoreTrashEntry"]>(),
    purgeTrashEntry: vi.fn<TrashCommandPort["purgeTrashEntry"]>(),
  };
  const clock = vi.fn(() => time);
  const cases = new EntryTrashUseCases({
    activeEntries: { load },
    trash,
    clock: { now: clock },
    retention: { retentionDays },
  });
  return { cases, load, trash, clock };
}

function collectionEntry(published: boolean): ContentEntry {
  const draft = {
    id: contentSnapshotId("draft"),
    entryId,
    state: "draft",
    revision: 8,
    title: "Keep",
    fields: {},
    blocks: [],
    createdAt: now,
    updatedAt: now,
    updatedBy: admin,
  } as const;
  return {
    id: entryId,
    model: { kind: "collection", key: contentModelKey("posts") },
    draft,
    ...(published
      ? { published: { ...draft, id: publishedId, state: "published", revision: 7 } }
      : {}),
  };
}

test.each([
  viewer,
  {
    ...admin,
    authority: {
      permissions: ["content:write", "content:publish", "content:purge"],
      operations: ["listTrash", "moveToTrash", "restoreTrashEntry", "purgeTrashEntry"],
    },
  },
] satisfies readonly Actor[])(
  "$role requires a writing browser session before any port access",
  async (actor) => {
    const { cases, load, trash, clock } = fixture();
    for (const run of [
      () => cases.list(actor, { limit: 20 }),
      () => cases.move(actor, revision),
      () => cases.restore(actor, revision),
      () => cases.purge(actor, { ...revision, confirmation: "Keep" }),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: "AUTHORIZATION_DENIED" });
    }
    expect(load).not.toHaveBeenCalled();
    expect(clock).not.toHaveBeenCalled();
    for (const port of Object.values(trash)) expect(port).not.toHaveBeenCalled();
  },
);

test("writers can browse and restore another actor's entry while cleanup is paused", async () => {
  const { cases, load, trash } = fixture(null);
  const query = { limit: 20, q: "Keep" };
  expect(await cases.list(editor, query)).toEqual({ items: [], total: 0, now, cleanup: "paused" });
  expect(trash.listTrash).toHaveBeenCalledWith(query);

  const { published: _published, ...entry } = collectionEntry(false);
  const restored = { status: "restored", entry, warnings: [] } as const;
  trash.restoreTrashEntry.mockResolvedValue(restored);
  await expect(cases.restore(editor, revision)).resolves.toEqual(restored);
  expect(trash.restoreTrashEntry).toHaveBeenCalledWith({
    ...revision,
    restoredBy: editor,
    restoredAt: now,
  });
  await expect(cases.purge(editor, { ...revision, confirmation: "Keep" })).rejects.toMatchObject({
    code: "AUTHORIZATION_DENIED",
  });
  expect(trash.purgeTrashEntry).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});

test.each([
  [null, "paused"],
  [7, "enabled"],
] as const)(
  "Trash reports stored deadlines and server time with retention %s",
  async (days, cleanup) => {
    const { cases, trash } = fixture(days);
    const deletedAt = unixMilliseconds(now - 200);
    const retained = {
      entryId,
      modelKey: contentModelKey("posts"),
      modelLabel: "Posts",
      title: "Keep",
      revision: 9,
      deletedBy: { id: admin.id, displayName: "Admin" },
      deletedAt,
    };
    const items = [
      { ...retained, purgeAt: unixMilliseconds(now - 100) },
      { ...retained, entryId: contentEntryId("undated"), purgeAt: null },
    ];
    trash.listTrash.mockResolvedValue({ items, total: 3 });
    await expect(cases.list(editor, { limit: 2 })).resolves.toEqual({
      items,
      total: 3,
      now,
      cleanup,
    });
  },
);

test("manual purge supplies exact confirmation and remains available while cleanup is paused", async () => {
  const { cases, trash } = fixture(null);
  const input = { ...revision, confirmation: " Keep " };
  trash.purgeTrashEntry.mockResolvedValue({ status: "confirmation-mismatch" });
  await expect(cases.purge(admin, input)).resolves.toEqual({ status: "confirmation-mismatch" });
  expect(trash.purgeTrashEntry).toHaveBeenCalledWith({
    ...input,
    purgedBy: admin,
    purgedAt: now,
  });
});

test("a move of a route-less publication escalates permission and binds the removed snapshot", async () => {
  const { cases, load, trash } = fixture();
  load.mockResolvedValue(collectionEntry(true));
  const input = {
    ...revision,
    linkImpact: { receipt: "url-receipt", acknowledgePublishedLinks: true },
    referenceImpact: { receipt: "typed-receipt", acknowledgeDraftReferences: true },
  } as const;
  await expect(cases.move(editor, input)).rejects.toMatchObject({ code: "AUTHORIZATION_DENIED" });
  expect(trash.moveToTrash).not.toHaveBeenCalled();

  trash.moveToTrash.mockResolvedValue({ status: "moved", revision: 9, build: null });
  await expect(cases.move(admin, input)).resolves.toMatchObject({ status: "moved", revision: 9 });
  expect(trash.moveToTrash).toHaveBeenCalledWith({
    ...input,
    deletedAt: now,
    deletedBy: admin,
    expectedPublishedSnapshotId: publishedId,
    purgeAt: Date.parse("2026-10-31T20:00:00.000Z"),
    events: [
      {
        type: "site.build.requested",
        requestedAt: now,
        payload: {
          reason: "publication",
          requestedAt: now,
          requestedBy: admin.id,
          publishedSnapshotId: publishedId,
        },
      },
    ],
  });
});

test("a paused draft move has no deadline or build", async () => {
  const { cases, load, trash } = fixture(null);
  load.mockResolvedValue(collectionEntry(false));
  trash.moveToTrash.mockResolvedValue({ status: "moved", revision: 9, build: null });
  await expect(cases.move(editor, revision)).resolves.toMatchObject({ status: "moved" });
  expect(trash.moveToTrash).toHaveBeenCalledWith({
    ...revision,
    deletedAt: now,
    deletedBy: editor,
    expectedPublishedSnapshotId: null,
    purgeAt: null,
    events: [],
  });
});

test("a deadline that would overflow after startup prevents a move write", async () => {
  const { cases, load, trash } = fixture(
    7,
    unixMilliseconds(Date.parse("9999-12-27T00:00:00.000Z")),
  );
  load.mockResolvedValue(collectionEntry(false));
  await expect(cases.move(editor, revision)).rejects.toThrow("config.trash.retentionDays");
  expect(trash.moveToTrash).not.toHaveBeenCalled();
});
