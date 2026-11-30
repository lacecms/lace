import { expect, test, vi } from "vitest";
import { defineCollection, defineConfig } from "@lacecms/config";
import { actorId, contentSnapshotId, DomainError, unixMilliseconds } from "@lacecms/domain";
import type { Actor, ContentEntry } from "@lacecms/domain";
import { NODE_LIST_QUERY_LIMITS as TEST_LIST_QUERY_LIMITS } from "@lacecms/content";
import { contentPort } from "../test-support/content-port.js";
import { ContentUseCases } from "./use-cases.js";
import type { ContentMutationObserver } from "./mutation-observer.js";

test("observes resolved entries and committed build receipts without changing command results", async () => {
  const actor: Actor = { id: actorId("operator"), role: "admin" };
  const config = await defineConfig({
    content: [defineCollection({ key: "posts", version: 1, route: "/posts/:slug", fields: {} })],
  });
  const entries = new Map<string, ContentEntry>();
  const receipt = { eventId: "pending-build", targetVersion: 4 };
  let replay = false;
  let sequence = 0;
  const cases = new ContentUseCases({
    config: config.runtime,
    listQueryLimits: TEST_LIST_QUERY_LIMITS,
    clock: { now: () => unixMilliseconds(1) },
    idGenerator: { next: () => `generated-${++sequence}` },
    media: {
      loadMedia: async () => null,
      loadMediaMany: async () => [],
    },
    content: contentPort({
      create: async ({ entry }) => {
        entries.set(entry.id, entry);
        return { entry, status: "created" };
      },
      load: async ({ entryId }) => entries.get(entryId) ?? null,
      saveCompleteDraft: async ({ entryId, mutation }) => {
        if (mutation.expectedRevision !== 1)
          throw new DomainError("CONTENT_REVISION_CONFLICT", "Stale draft");
        return { entry: entries.get(entryId)!, status: "saved" };
      },
      publish: async ({ entryId }) => {
        const entry = entries.get(entryId)!;
        if (replay) return { entry, outcome: "replayed", status: "published" };
        const published: ContentEntry = {
          ...entry,
          published: { ...entry.draft, state: "published", id: contentSnapshotId("published") },
        };
        entries.set(entryId, published);
        return { entry: published, outcome: "published", status: "published", ...receipt };
      },
      revertDraft: async ({ entryId }) => ({ entry: entries.get(entryId)!, status: "reverted" }),
      unpublish: async ({ entryId }) => {
        const { published: _published, ...draft } = entries.get(entryId)!;
        entries.set(entryId, draft);
        return replay
          ? { entry: draft, outcome: "replayed", status: "unpublished" }
          : { entry: draft, outcome: "unpublished", status: "unpublished", ...receipt };
      },
      delete: async ({ entryId, expectedPublishedSnapshotId }) => {
        entries.delete(entryId);
        return { status: "deleted", ...(expectedPublishedSnapshotId ? receipt : {}) };
      },
    }),
  });
  const observed = vi.fn<ContentMutationObserver>();
  const draft = { actor, title: "Private content", fields: {}, blocks: [], slug: "example" };
  const entry = await cases.create({ ...draft, modelKey: "posts" }, observed);
  const identity = { entryId: entry.id, modelKey: "posts", mutationOutcome: "committed" };
  const input = { actor, entryId: entry.id, expectedRevision: 1 };
  const duplicate = await cases.duplicate(input, observed);
  await cases.save({ ...draft, ...input }, observed);
  await expect(
    cases.save({ ...draft, ...input, expectedRevision: 2 }, observed),
  ).rejects.toMatchObject({
    code: "CONTENT_REVISION_CONFLICT",
  });
  const published = await cases.publish(input, observed);
  expect(published.build).toEqual({ status: "queued", targetVersion: 4 });
  expect(published).not.toHaveProperty("eventId");
  await cases.revertDraft(input, observed);
  replay = true;
  expect((await cases.publish({ ...input, idempotencyKey: "replay" }, observed)).build).toEqual({
    status: "not-dispatched",
  });
  const unpublish = {
    actor,
    entryId: entry.id,
    expectedPublishedSnapshotId: contentSnapshotId("published"),
    idempotencyKey: "unpublish",
  };
  replay = false;
  expect((await cases.unpublish(unpublish, observed)).build).toEqual({
    status: "queued",
    targetVersion: 4,
  });
  replay = true;
  expect((await cases.unpublish(unpublish, observed)).build).toEqual({ status: "not-dispatched" });
  await expect(
    cases.delete({ ...input, entryId: duplicate.id }, observed),
  ).resolves.toBeUndefined();
  replay = false;
  await cases.publish(input, () => {
    throw new Error("Diagnostic observer failure");
  });
  await expect(cases.delete(input, observed)).resolves.toBeUndefined();
  expect(observed.mock.calls.map(([value]) => value)).toEqual([
    { ...identity, operation: "create" },
    { ...identity, operation: "duplicate", entryId: duplicate.id },
    { ...identity, operation: "save" },
    { ...identity, operation: "publish", ...receipt },
    { ...identity, operation: "revert" },
    { ...identity, operation: "publish", mutationOutcome: "replayed" },
    { ...identity, operation: "unpublish", ...receipt },
    { ...identity, operation: "unpublish", mutationOutcome: "replayed" },
    { ...identity, operation: "delete", entryId: duplicate.id },
    { ...identity, operation: "delete", ...receipt },
  ]);
});
