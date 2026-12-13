import { actorId, contentEntryId, contentModelKey, unixMilliseconds } from "@lacecms/domain";
import type { Actor } from "@lacecms/domain";
import type { TrashGroupReadPort } from "../ports/entry-trash-groups.js";
import type { ConfirmTrashGroup, TrashReviewPort } from "../ports/entry-trash-reviews.js";
import { expect, test, vi } from "vitest";
import { EntryTrashGroupUseCases } from "./entry-trash-group-access.js";

const admin = { id: actorId("admin"), role: "admin" } as const;
const editor = { id: actorId("editor"), role: "editor" } as const;
const viewer = { id: actorId("viewer"), role: "viewer" } as const;
const now = unixMilliseconds(1_000);
const post = { entryId: contentEntryId("entry"), expectedRevision: 8 };
const confirm: ConfirmTrashGroup = { confirmed: true, reviewId: "review", requestKey: "key" };

function fixture() {
  const clock = vi.fn(() => now);
  const groups = {
    reviewTrash: vi.fn<TrashReviewPort["reviewTrash"]>(),
    admitTrashGroup: vi
      .fn<TrashReviewPort["admitTrashGroup"]>()
      .mockResolvedValue({ status: "expired" }),
    findTrashGroupByKey: vi.fn<TrashGroupReadPort["findTrashGroupByKey"]>(),
    readTrashGroup: vi.fn<TrashGroupReadPort["readTrashGroup"]>(),
  };
  return { clock, groups, cases: new EntryTrashGroupUseCases({ now: clock }, groups) };
}

test.each([
  viewer,
  { ...admin, authority: { permissions: ["content:write", "content:purge"], operations: [] } },
] satisfies readonly Actor[])(
  "group requests deny $role before looking up protected records",
  async (actor) => {
    const { cases, groups, clock } = fixture();
    for (const run of [
      () => cases.review(actor, { action: "restore", selection: [post] }),
      () => cases.confirm(actor, confirm),
      () => cases.recover(actor, "key"),
      () => cases.page(actor, "group", { limit: 20 }),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: "AUTHORIZATION_DENIED" });
    }
    expect(clock).not.toHaveBeenCalled();
    for (const port of Object.values(groups)) expect(port).not.toHaveBeenCalled();
  },
);

test("only purge authority reaches permanent reviews", async () => {
  const { cases, groups } = fixture();
  const purge = { action: "purge", selection: [post] } as const;
  await expect(cases.review(editor, purge)).rejects.toMatchObject({ code: "AUTHORIZATION_DENIED" });
  await expect(cases.review(editor, { action: "empty" })).rejects.toMatchObject({
    code: "AUTHORIZATION_DENIED",
  });
  expect(groups.reviewTrash).not.toHaveBeenCalled();

  await cases.review(admin, { action: "empty" });
  expect(groups.reviewTrash).toHaveBeenCalledWith(
    {
      actorId: admin.id,
      allowedActions: ["move", "restore", "purge", "empty"],
      canMovePublished: true,
    },
    { action: "empty" },
    { now, expiresAt: 901_000 },
  );
});

test("review, confirmation, replay and status carry only the actor's current access", async () => {
  const { cases, groups } = fixture();
  const move = { action: "move", modelKey: contentModelKey("posts"), selection: [post] } as const;
  const access = {
    actorId: editor.id,
    allowedActions: ["move", "restore"],
    canMovePublished: false,
  };
  const page = { limit: 20 };
  await cases.review(editor, move);
  await cases.confirm(editor, confirm);
  await cases.recover(editor, confirm.requestKey);
  await cases.page(editor, "group", page);

  expect(groups.reviewTrash).toHaveBeenCalledWith(access, move, { now, expiresAt: 901_000 });
  expect(groups.admitTrashGroup).toHaveBeenCalledWith(access, confirm, now);
  expect(groups.findTrashGroupByKey).toHaveBeenCalledWith(access, confirm.requestKey, now);
  expect(groups.readTrashGroup).toHaveBeenCalledWith(access, "group", page, now);
});
