import { defineCollection } from "@lacecms/config";
import { actorId, type Actor } from "@lacecms/domain";
import { expect, test } from "vitest";
import { admin, fixture, json } from "../test-support/app-harness.js";

const path = "/api/v1/admin/collections/posts/publication-groups";
const config = "/api/v1/admin/publication-groups/config";
const selected = [
  { entryId: "missing-a", revision: 1 },
  { entryId: "missing-b", revision: 2 },
];
function submit(selection = selected, key = "review-1") {
  return {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify({ selection }),
  };
}
test("durable route-less admission replays a lost response and pages the original selection", async () => {
  let actor: Actor = admin;
  const { app, sqlite, logs } = await fixture({
    bulkPublication: true,
    maxBodyBytes: 16384,
    resolveActor: async () => actor,
    models: [defineCollection({ key: "posts", version: 1 })],
  });
  const capability = await json(app, config);
  expect(capability.body).toEqual({ available: true, selectionLimit: 100 });
  const first = await json(app, path, submit());
  expect(first.response.status).toBe(202);
  const id = first.body.groupId;
  const replay = await json(app, path, submit([...selected].reverse()));
  expect(replay).toMatchObject({
    response: { status: 202 },
    body: { groupId: id },
  });
  const larger = await json(
    app,
    path,
    submit(
      Array.from({ length: 100 }, (_, index) => ({
        entryId: `private-selection-${index}`,
        revision: 1,
      })),
      "private-large-key",
    ),
  );
  expect(larger.response.status).toBe(202);
  const correlation = (response: Response) =>
    logs.find((record) => record.requestId === response.headers.get("x-request-id"));
  for (const request of [first, replay, larger]) {
    expect(correlation(request.response)).toEqual({
      actorId: "admin",
      durationMs: expect.any(Number),
      method: "POST",
      path,
      status: 202,
      requestId: request.response.headers.get("x-request-id"),
      operation: "submitPublicationGroup",
      modelKey: "posts",
      groupId: request.body.groupId,
    });
  }
  const refused = await json(app, path, submit(selected.slice(1)));
  expect(refused.response.status).toBe(409);
  expect(correlation(refused.response)).not.toHaveProperty("groupId");
  expect(JSON.stringify(logs)).not.toMatch(/private-selection-|private-large-key|review-1/);
  const read = path + "/" + id;
  const page = await json(app, read + "?limit=1");
  expect(page.body).toMatchObject({
    groupId: id,
    closedAt: null,
    receipt: null,
    counts: { pending: 0, current: 0, published: 0, failed: 2 },
    items: [{ ...selected[0], ordinal: 0, state: "failed", reason: "ENTRY_MISSING" }],
    nextCursor: "0",
  });
  expect(page.response.headers.get("cache-control")).toBe("no-store");
  const last = await json(app, read + "?limit=1&after=" + page.body.nextCursor);
  expect(last.body.items).toMatchObject([{ ...selected[1], ordinal: 1 }]);
  expect(last.body).not.toHaveProperty("nextCursor");
  for (const query of ["limit=101", "limit=0", "after=-1", "after=1.1"])
    expect((await json(app, read + "?" + query)).response.status).toBe(422);
  expect((await json(app, read.replace("/posts/", "/other/"))).response.status).toBe(404);
  actor = { id: actorId("other-admin"), role: "admin" };
  sqlite.connection
    .prepare(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, '', 'other@lace.test', 1, 'admin', 0, 1, 1)",
    )
    .run(actor.id);
  expect((await json(app, read)).response.status).toBe(404);
});
test("session and publication authority protect intake, capability and results", async () => {
  let actor: Actor | null = null;
  const { app, store } = await fixture({ bulkPublication: true, resolveActor: async () => actor });
  for (const identity of [
    null,
    { ...admin, role: "viewer" },
    { ...admin, role: "editor" },
    { ...admin, authority: { operations: [], permissions: ["content:publish"] } },
  ] as const) {
    actor = identity;
    for (const [url, init] of [
      [path, submit()],
      [path + "/private", {}],
      [config, {}],
    ] as const)
      expect((await json(app, url, init)).response.status).toBe(actor ? 403 : 401);
  }
  actor = admin;
  for (const token of ["import", "delegated", "build"]) {
    const init = submit();
    expect(
      (
        await json(app, path, {
          ...init,
          headers: { ...init.headers, authorization: "Bearer " + token },
        })
      ).response.status,
    ).toBe(403);
    expect(
      (await json(app, path + "/private", { headers: { authorization: "Bearer " + token } }))
        .response.status,
    ).toBe(403);
  }
  expect(await store.publicationGroups.due(Date.now(), 1)).toEqual([]);
});
test("invalid scopes and selections or disabled processing never allocate a group", async () => {
  const { app, store } = await fixture({ bulkPublication: true, maxBodyBytes: 100000 });
  const home = await json(app, "/api/v1/admin/models/home/entries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Home", fields: {}, blocks: [] }),
  });
  expect(home.response.status).toBe(201);
  for (const rows of [
    [],
    [selected[0]!, selected[0]!],
    [{ entryId: home.body.id, revision: 1 }, ...selected],
    [{ entryId: "one", revision: 0 }],
    Array.from({ length: 101 }, (_, n) => ({ entryId: String(n), revision: 1 })),
  ])
    expect((await json(app, path, submit(rows))).response.status).toBe(422);
  expect((await json(app, path.replace("/posts/", "/home/"), submit())).response.status).toBe(422);
  expect(
    (await json(app, path, { ...submit(), headers: { "content-type": "application/json" } }))
      .response.status,
  ).toBe(422);
  expect(await store.publicationGroups.due(Date.now(), 1)).toEqual([]);
  const { app: disabled } = await fixture();
  expect((await json(disabled, config)).body.available).toBe(false);
  expect((await json(disabled, path, submit())).response.status).toBe(503);
});
