import { openReferenceFixture } from "../links/entry-references.js";
import {
  MAX_PUBLICATION_SELECTION,
  advancePublicationGroup,
  siteBuildEvent,
  processPublicationMember,
} from "@lacecms/application";
import type {
  PreparedPublication,
  PublicationGroupPort,
  PublicationSelection,
  PublishContentEntryUseCaseInput,
} from "@lacecms/application";
import { contentEntryId, unixMilliseconds } from "@lacecms/domain";
import { beginPreview } from "../preview/fixtures.js";
import { admin, publish, save, type RepositoryContractHarness } from "../shared.js";
import type { RepositoryContractCase, RepositoryContractRuntime } from "../shared.js";
import { entry, registerContract, resolveRoute, seedModels, seedUser } from "../shared.js";

export const cases: RepositoryContractCase[] = [];
const contract = registerContract(cases);
async function setup(runtime: RepositoryContractRuntime) {
  const h = await runtime.open({ resolveModel: resolveRoute });
  await seedModels(h.sql, "posts", "testimonials", "home");
  await seedUser(h.sql, "admin", "Admin", "a@lace.test");
  await h.sql.run("update user set role='admin' where id='admin'");
  for (const id of ["a", "b"])
    await h.repository.create({
      entry: entry(id, "posts", { slug: id, updatedAt: 1 }),
      mediaReferences: [],
    });
  return h;
}
const request = {
  actorId: "admin",
  modelKey: "posts",
  requestKey: "review",
  selection: [
    { entryId: "b", revision: 1 },
    { entryId: "a", revision: 1 },
  ],
};

contract(
  "publication group admission is atomic, replayable, paged and fenced",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const groups = h.repository.publicationGroups;
    const faulty = h.reopen({
      beforeMutation: (name) => {
        if (name === "group.items") throw Error("injected");
      },
    }).publicationGroups;
    await expect(faulty.admit(request, 1)).rejects.toThrow();
    expect(await groups.due(1, 1)).toEqual([]);
    const [one, two] = await Promise.all([
      groups.admit(request, 2),
      h
        .reopen()
        .publicationGroups.admit({ ...request, selection: [...request.selection].reverse() }, 2),
    ]);
    expect(one).toEqual(two);
    if (one.kind !== "accepted") throw Error("group expected");
    const id = one.groupId;
    expect(await groups.admit({ ...request, selection: request.selection.slice(0, 1) }, 3)).toEqual(
      { kind: "conflict" },
    );
    expect(
      await groups.admit({ ...request, requestKey: "two", modelKey: "testimonials" }, 3),
    ).toEqual({ kind: "invalid" });
    expect(await groups.admit({ ...request, requestKey: "two", modelKey: "home" }, 3)).toEqual({
      kind: "invalid",
    });
    expect(await groups.admit({ ...request, actorId: "missing" }, 3)).toEqual({
      kind: "forbidden",
    });
    const page = await groups.page(id, "admin", "posts", -1, 1, 3);
    expect(page?.counts.pending).toBe(2);
    expect(page?.items).toHaveLength(1);
    expect((await groups.page(id, "admin", "posts", 0, 1, 3))?.items[0]?.entryId).not.toBe(
      page?.items[0]?.entryId,
    );
    expect(await groups.page(id, "other", "posts", -1, 1, 3)).toBeNull();
    const first = await groups.claim(id, 4);
    if (!first) throw Error("lease expected");
    expect(await groups.claim(id, 5)).toBeNull();
    const next = await groups.claim(id, 60_004);
    expect(next?.generation).toBeGreaterThan(first.generation);
    const candidate = await preparer(h).preparePublication({
      actor: admin,
      entryId: contentEntryId("a"),
      expectedRevision: 1,
    });
    expect(await groups.publish(first, candidate, 60_005)).toBe(false);
    expect(
      await groups.settle(first, request.selection[0]!, 60_005, { reason: "stale-worker" }),
    ).toBeNull();
    expect(await h.repository.publishedContentVersion()).toBe(0);
    expect(await groups.release(first, 60_005)).toBe(false);
    expect(await groups.release(next!, 60_005)).toBe(true);
    expect(await groups.purge(1_000_000_000)).toBe(0);
    await h.sql.run("update publication_groups set closed_at=100 where id=?", id);
    const expiry = 100 + 7 * 86_400_000;
    expect(await groups.admit(request, expiry - 1)).toEqual(one);
    expect(await groups.page(id, "admin", "posts", -1, 1, expiry)).toBeNull();
    expect(await groups.purge(expiry)).toBe(1);
    expect(await h.sql.all("select * from publication_group_items")).toEqual([]);
    expect(await groups.admit(request, expiry)).not.toEqual(one);
  },
);

async function accepted(
  groups: PublicationGroupPort,
  selection: PublicationSelection[],
  now = 100,
  requestKey = request.requestKey,
) {
  const receipt = await groups.admit({ ...request, requestKey, selection }, now);
  if (receipt.kind !== "accepted") throw Error("Expected admission");
  const lease = await groups.claim(receipt.groupId, now);
  if (!lease) throw Error("Expected lease");
  return lease;
}

function preparer(h: RepositoryContractHarness) {
  return {
    async preparePublication(input: PublishContentEntryUseCaseInput): Promise<PreparedPublication> {
      const entry = await h.repository.load({ entryId: input.entryId });
      if (!entry) throw Error("Expected entry");
      return {
        command: {
          ...publish(
            entry.id,
            input.expectedRevision,
            150,
            `${entry.id}-group-${input.expectedRevision}`,
          ),
          publishedBy: admin,
        },
        entry,
        structureHash: "structure",
        projectionHash: "projection",
      };
    },
  };
}

contract(
  "publication group members fence snapshots, previews, authority and revision outcomes",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const { repository: r, sql } = h;
    const groups = r.publicationGroups;
    for (const [id, slug] of [
      ["conflict", "a"],
      ["stale", "stale"],
      ["revoked", "revoked"],
    ] as const)
      await r.create({ entry: entry(id, "posts", { updatedAt: 1, slug }), mediaReferences: [] });
    const selection = ["a", "b", "stale", "conflict", "missing", "revoked"].map((entryId) => ({
      entryId,
      revision: 1,
    }));
    const lease = await accepted(groups, selection);
    const prepare = preparer(h);
    const run = (i: number, g = groups) =>
      processPublicationMember(g, lease, selection[i]!, prepare, () => 160);
    const target = (await r.load({ entryId: contentEntryId("a") }))!;
    const { claim } = await beginPreview(r, target, "group-preview");
    const faulty = h.reopen({
      beforeMutation: (name) => {
        if (name === "group.published") throw Error("injected");
      },
    }).publicationGroups;
    await expect(run(0, faulty)).rejects.toThrow();
    expect((await r.preview.currentPreview(target.id, unixMilliseconds(160)))?.state).not.toBe(
      "invalidated",
    );
    expect(await r.publishedContentVersion()).toBe(0);
    expect(await run(0)).toBe("published");
    expect((await r.preview.currentPreview(target.id, unixMilliseconds(160)))?.state).toBe(
      "invalidated",
    );
    expect(await r.preview.claimPreview(claim)).toBeNull();
    expect(await run(0)).toBe("published");
    expect(await sql.all("select * from outbox_events")).toEqual([]);
    // A standalone publisher wins after group validation and before the group commit.
    const racing = {
      async preparePublication(input: PublishContentEntryUseCaseInput) {
        const candidate = await prepare.preparePublication(input);
        await h.reopen().publish(publish("b", 1, 159, "standalone"));
        return candidate;
      },
    };
    expect(await processPublicationMember(groups, lease, selection[1]!, racing, () => 160)).toBe(
      "current",
    );
    await r.saveCompleteDraft(save("stale", 1, 157, { slug: "stale" }));
    await r.publish(publish("stale", 2, 159));
    expect(await run(2)).toBe("failed");
    expect(await run(3)).toBe("failed");
    expect(await run(4)).toBe("failed");
    const revoking = {
      async preparePublication(input: PublishContentEntryUseCaseInput) {
        const candidate = await prepare.preparePublication(input);
        await sql.run("update user set disabled=1 where id='admin'");
        return candidate;
      },
    };
    expect(await processPublicationMember(groups, lease, selection[5]!, revoking, () => 160)).toBe(
      "failed",
    );
    expect(await r.publishedContentVersion()).toBe(3);
    await sql.run("update user set disabled=0 where id='admin'");
    const page = await groups.page(lease.groupId, "admin", "posts", -1, 10, 161);
    expect(page?.counts).toEqual({ published: 1, current: 1, failed: 4, pending: 0 });
    expect(page?.items.map((row) => row.reason)).toEqual([
      null,
      null,
      "CONTENT_REVISION_CONFLICT",
      "CONTENT_ROUTE_CONFLICT",
      "ENTRY_MISSING",
      "AUTHORIZATION_DENIED",
    ]);
  },
);

contract(
  "publication group schedules selected dependencies and terminates blocked rows",
  async (runtime, expect) => {
    const { sql, repository, create, save, service, reopen } = await openReferenceFixture(runtime);
    await seedUser(sql, "admin", "Admin", "admin@lace.test");
    await sql.run("update user set role='admin' where id='admin'");
    const groups = repository.publicationGroups;
    async function run(
      key: string,
      entries: readonly { id: string; draft: { revision: number } }[],
    ) {
      const lease = await accepted(
        groups,
        entries.map((e) => ({ entryId: e.id, revision: e.draft.revision })),
        100,
        key,
      );
      for (let i = 0; i <= entries.length * 3; i++) {
        const resumed = reopen().publicationGroups;
        const item = await resumed.next(lease, 110);
        if (!item) return (await groups.page(lease.groupId, "admin", "posts", -1, 100, 120))!;
        await processPublicationMember(resumed, lease, item, service, () => 111);
      }
      throw Error("Dependent rows made no progress");
    }
    const author = await create("author");
    const review = await create("review", { related: [author.id] });
    expect((await run("reverse", [review, author])).counts.published).toBe(2);
    const removeEdge = await save(review, {});
    const reverseEdge = await save(author, { related: [review.id] });
    expect((await run("remove-edge", [reverseEdge, removeEdge])).counts.published).toBe(2);
    const blocked = await create("unpublished");
    const dependent = await create("dependent", { related: [blocked.id] });
    const result = await run("outside", [dependent]);
    expect(result.items[0]).toMatchObject({
      state: "failed",
      reason: "reference_target_unpublished",
      fieldPath: "/fields/related/0",
      blocker: blocked.id,
    });
    await save(blocked, {});
    expect(
      (await run("failed-prerequisite", [dependent, blocked])).items.map((i) => i.reason),
    ).toEqual(["reference_target_unpublished", "CONTENT_REVISION_CONFLICT"]);
    const first = await create("first");
    const second = await create("second", { url: `entry:${first.id}` });
    const mutual = await save(first, { url: `entry:${second.id}` });
    const independent = await create("independent");
    const cycle = await run("no-progress", [second, mutual, independent]);
    expect(cycle.counts).toEqual({ pending: 0, current: 0, published: 1, failed: 2 });
    expect(cycle.items.slice(0, 2).map((i) => i.reason)).toEqual([
      "internal_link_unavailable",
      "internal_link_unavailable",
    ]);
  },
);

contract(
  "publication group retries transient failures after checking durable state",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const groups = h.repository.publicationGroups;
    let lease = await accepted(groups, [
      { entryId: "a", revision: 1 },
      { entryId: "b", revision: 1 },
    ]);
    const busy = Object.assign(new Error("retry"), { code: "SQLITE_BUSY" });
    const unavailable = {
      preparePublication: async () => {
        throw busy;
      },
    };
    const a = { entryId: "a", revision: 1 };
    let at = 101;
    for (const [attempt, delay] of [1000, 2000, 0].entries()) {
      expect(await processPublicationMember(groups, lease, a, unavailable, () => at)).toBe(
        attempt === 2 ? "failed" : "pending",
      );
      if (delay) expect(await groups.claim(lease.groupId, at + delay - 1)).toBeNull();
      at += delay;
      lease = (await groups.claim(lease.groupId, at))!;
    }
    const b = { entryId: "b", revision: 1 };
    const committed = h.reopen().publicationGroups;
    const lostResponse = Object.create(committed) as PublicationGroupPort;
    lostResponse.publish = async (...args) => {
      await committed.publish(...args);
      throw busy;
    };
    expect(await processPublicationMember(lostResponse, lease, b, preparer(h), () => at)).toBe(
      "published",
    );
    const page = await groups.page(lease.groupId, "admin", "posts", -1, 5, at);
    expect(page?.items.map((i) => i.reason)).toEqual(["STORAGE_RETRY_EXHAUSTED", null]);
    expect(await h.repository.publishedContentVersion()).toBe(1);
  },
);

contract(
  "publication group closure fences one build and preserves its receipt across lost responses",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const groups = h.repository.publicationGroups;
    const lease = await accepted(groups, request.selection);
    const prepared = preparer(h);
    function close(g: PublicationGroupPort, at: number, l = lease) {
      return g.close(
        l,
        siteBuildEvent({
          reason: "publication",
          requestedBy: l.actorId,
          requestedAt: at,
          publishedSnapshotId: null,
        }),
        at,
      );
    }
    expect(await close(groups, 101)).toBe(false);
    await processPublicationMember(groups, lease, request.selection[0]!, prepared, () => 110);
    expect(await h.sql.all("select * from outbox_events")).toEqual([]);
    expect(await close(groups, 111)).toBe(false);
    await processPublicationMember(groups, lease, request.selection[1]!, prepared, () => 112);
    const stale = lease;
    const successor = (await groups.claim(lease.groupId, 60100))!;
    expect(await close(groups, 60100, stale)).toBe(false);
    await h.sql.run("delete from user where id='admin'");
    const faulty = h.reopen({
      beforeMutation: (n) => {
        if (n === "group.close") throw Error("before commit");
      },
    }).publicationGroups;
    await expect(close(faulty, 60101, successor)).rejects.toThrow();
    expect(await h.sql.all("select * from outbox_events")).toEqual([]);
    const afterCommit = async (store: PublicationGroupPort) => {
      if (await close(store, 60102, successor)) throw Error("lost closure response");
      return false;
    };
    const result = await Promise.allSettled([
      afterCommit(groups),
      afterCommit(h.reopen().publicationGroups),
    ]);
    expect(result.filter((r) => r.status === "fulfilled")).toEqual([
      { status: "fulfilled", value: false },
    ]);
    expect(result.filter((r) => r.status === "rejected")).toEqual([
      { status: "rejected", reason: new Error("lost closure response") },
    ]);
    expect(await close(groups, 60103, successor)).toBe(false);
    const [event] = await h.sql.all<{ id: string; payload_json: string }>(
      "select id,payload_json from outbox_events",
    );
    expect(event).toBeDefined();
    expect(JSON.parse(event!.payload_json)).toMatchObject({
      reason: "publication",
      requestedAt: 60102,
      requestedBy: "admin",
      targetVersion: 2,
      publishedSnapshotId: null,
    });
    const [row] = await h.sql.all<{ receipt_json: string }>(
      "select receipt_json from publication_groups",
    );
    expect(JSON.parse(row!.receipt_json)).toEqual({
      eventId: event!.id,
      targetVersion: 2,
      coalesced: false,
    });
    expect(await h.repository.publishedContentVersion()).toBe(2);

    await seedUser(h.sql, "admin", "Admin", "a@lace.test");
    await h.sql.run("update user set role='admin' where id='admin'");
    const unchanged = await accepted(
      groups,
      [
        { entryId: "a", revision: 1 },
        { entryId: "missing", revision: 1 },
      ],
      70_000,
      "unchanged",
    );
    for (const member of [
      { entryId: "a", revision: 1 },
      { entryId: "missing", revision: 1 },
    ])
      await processPublicationMember(groups, unchanged, member, prepared, () => 70_001);
    const before = await h.sql.all("select * from outbox_events");
    expect(await close(groups, 70_002, unchanged)).toBe(true);
    expect(await h.sql.all("select * from outbox_events")).toEqual(before);
    expect(
      (await groups.page(unchanged.groupId, "admin", "posts", -1, 10, 70_003))?.receipt,
    ).toBeNull();
    await h.repository.saveCompleteDraft(save("a", 1, 70_010, { slug: "a" }));
    const changed = await accepted(groups, [{ entryId: "a", revision: 2 }], 70_011, "coalesce");
    await processPublicationMember(
      groups,
      changed,
      { entryId: "a", revision: 2 },
      prepared,
      () => 70_012,
    );
    expect(await close(groups, 70_013, changed)).toBe(true);
    expect((await groups.page(changed.groupId, "admin", "posts", -1, 10, 70_014))?.receipt).toEqual(
      { eventId: event!.id, targetVersion: 3, coalesced: true },
    );
    expect(
      (await groups.page(lease.groupId, "admin", "posts", -1, 1, 70_014))?.receipt?.targetVersion,
    ).toBe(2);
  },
);

contract(
  "publication group advances route-less rows in bounded portions",
  async (runtime, expect) => {
    const h = await setup(runtime);
    const groups = h.repository.publicationGroups;
    const record = entry("record", "testimonials", { updatedAt: 1 });
    await h.repository.create({ entry: record, mediaReferences: [] });
    const scope = { ...request, modelKey: "testimonials" };
    const rows = Array.from({ length: MAX_PUBLICATION_SELECTION - 1 }, (_, i) => ({
      entryId: "文".repeat(252) + String(i).padStart(3, "0"),
      revision: 1,
    }));
    const selection = [{ entryId: record.id, revision: 1 }, ...rows];
    for (const invalid of [
      [],
      [selection[0]!, selection[0]!],
      [...selection, { entryId: "over", revision: 1 }],
    ]) {
      expect(await groups.admit({ ...scope, selection: invalid }, 100)).toEqual({
        kind: "invalid",
      });
    }
    const admitted = await groups.admit({ ...scope, selection }, 100);
    if (admitted.kind !== "accepted") throw Error("Expected a bounded group");
    const take = async () => {
      const lease = await groups.claim(admitted.groupId, 110);
      if (!lease) throw Error("Expected due group");
      await advancePublicationGroup(groups, lease, preparer(h), () => 110);
    };
    await take();
    expect(await h.sql.all("select * from outbox_events")).toEqual([]);
    await take();
    const result = await groups.page(admitted.groupId, "admin", "testimonials", -1, 100, 111);
    expect(result?.counts).toEqual({
      pending: 0,
      published: 1,
      current: 0,
      failed: MAX_PUBLICATION_SELECTION - 1,
    });
    expect(result?.receipt?.targetVersion).toBe(1);
    expect(await h.sql.all("select * from published_routes")).toEqual([]);
  },
);
