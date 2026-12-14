import { defineCollection, defineConfig } from "@lacecms/config";
import { actorId, contentModelKey, unixMilliseconds, type ContentEntry } from "@lacecms/domain";
import { expect, onTestFinished, test, vi } from "vitest";
import * as platform from "../index.js";
import { openNodeTestRuntime } from "../test-support/node-runtime-harness.js";

const day = 86_400_000;
const admin = { id: actorId("trash-admin"), role: "admin" } as const;
const notes = contentModelKey("notes");

test("Node polling recovers an expired lease and maintains Trash across a retention pause", async () => {
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => {
    info.mockRestore();
    errors.mockRestore();
  });
  let time = unixMilliseconds(1_000_000_000);
  const clock = { now: () => time };
  const config = (retentionDays: number | null) =>
    defineConfig({
      content: [defineCollection({ key: notes, version: 1 })],
      trash: { retentionDays },
    });
  const h = await openNodeTestRuntime(platform, {
    config: await config(1),
    clock,
    actor: admin,
    sync: true,
  });
  h.runtime.database.connection
    .prepare(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, '', ?, 1, 'admin', 0, 1, 1)",
    )
    .run(admin.id, "trash-admin@lace.test");
  const create = (title: string) =>
    h.runtime.content.create({ actor: admin, modelKey: notes, title, fields: {}, blocks: [] });
  const move = ({ id, draft }: ContentEntry) =>
    h.runtime.content.delete({ actor: admin, entryId: id, expectedRevision: draft.revision });
  const dated = await create("Private overdue title");
  const otherDated = await create("Second private overdue title");
  await move(dated);
  await move(otherDated);
  const deadline = time + day;
  const grouped = await create("Private group title");
  const review = await h.runtime.trashGroups.review(admin, {
    action: "move",
    modelKey: notes,
    selection: [{ entryId: grouped.id, expectedRevision: grouped.draft.revision }],
  });
  const unused = await h.runtime.trashGroups.review(admin, { action: "empty" });
  if (review.status !== "reviewed" || unused.status !== "reviewed")
    throw new Error("Missing review.");
  const confirmation = {
    reviewId: review.review.reviewId,
    requestKey: "private-replay-key",
    confirmed: true,
  } as const;
  const admitted = await h.runtime.trashGroups.confirm(admin, confirmation);
  if (admitted.status !== "accepted") throw new Error("Group was not admitted.");
  const { groupId } = admitted;
  const interrupted = await h.runtime.repository.trashGroups.worker.claimTrashGroup(groupId, time);
  if (!interrupted) throw new Error("Missing lease.");

  h.reopen(await config(null));
  await h.runtime.advanceTrashGroups();
  expect(await h.runtime.repository.load({ entryId: grouped.id })).toHaveProperty("id", grouped.id);
  time = unixMilliseconds(deadline);
  await h.runtime.maintainTrash();
  const reviews = () =>
    h.runtime.database.connection.prepare("select id from entry_trash_reviews").all();
  expect(reviews()).toEqual([{ id: confirmation.reviewId }]);
  expect((await h.runtime.repository.listTrash({ limit: 5 })).total).toBe(2);
  await h.runtime.advanceTrashGroups();
  await h.runtime.advanceTrashGroups();
  expect(await h.runtime.trashGroups.page(admin, groupId, { limit: 1 })).toMatchObject({
    counts: { moved: 1 },
    closedAt: time,
    build: null,
  });
  expect(await h.runtime.trashGroups.confirm(admin, confirmation)).toEqual({
    status: "replayed",
    groupId,
  });
  time = unixMilliseconds(time + 60_000);
  await h.runtime.maintainTrash();
  expect(reviews()).toEqual([]);
  expect(await h.runtime.trashGroups.confirm(admin, confirmation)).toEqual({
    status: "replayed",
    groupId,
  });

  h.reopen(await config(30));
  const purge = vi.spyOn(h.runtime.repository, "purgeDueTrashEntry");
  purge.mockRejectedValueOnce(new Error("storage for Private overdue title at secret/path"));
  await h.runtime.maintainTrash();
  expect(purge).toHaveBeenCalledTimes(2);
  expect((await h.runtime.repository.listTrash({ limit: 5 })).items).toHaveLength(2);
  expect(errors.mock.calls.map(([line]) => JSON.parse(line))).toEqual([
    {
      component: "trash-maintenance",
      outcome: "purge_failed",
      oldestDueAt: String(deadline),
      entryId: expect.any(String),
    },
  ]);
  time = unixMilliseconds(time + 60_000);
  await h.runtime.maintainTrash();
  expect((await h.runtime.repository.listTrash({ limit: 5 })).items).toMatchObject([
    { entryId: grouped.id, purgeAt: null },
  ]);
  expect(JSON.stringify([...info.mock.calls, ...errors.mock.calls])).not.toMatch(
    /Private|secret\/path|private-replay-key|DELETE/u,
  );
});
