import { expect, test } from "vitest";
import { admin, editor, fixture, json } from "../test-support/app-harness.js";
import type { Actor } from "@lacecms/domain";
import { testActor } from "@lacecms/test-utils";

const list = "/api/v1/admin/publication-schedules";
const entry = (id: string) => `/api/v1/admin/entries/${id}/publication-schedule`;
type App = Awaited<ReturnType<typeof fixture>>["app"];
async function check(app: App, path: string, status: number, init?: RequestInit) {
  const { response, body } = await json(app, path, init);
  expect(response.status, JSON.stringify(body)).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  if (status === 401) expect(response.headers.get("www-authenticate")).toBe('Session realm="lace"');
  return body;
}
async function create(app: App, slug = "first") {
  const { body, response } = await json(app, "/api/v1/admin/models/posts/entries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: slug, slug, fields: {}, blocks: [] }),
  });
  expect(response.status).toBe(201);
  return entry(body.id);
}
test("session readers see absence and pages but cannot bypass query or credential checks", async () => {
  let actor: Actor | null = admin;
  const { app } = await fixture({ resolveActor: async () => actor });
  const path = await create(app);
  for (actor of [admin, editor, { ...editor, role: "viewer" }] as const) {
    expect(await check(app, path, 200)).toMatchObject({
      schedule: null,
      version: null,
      intakeEnabled: false,
    });
    expect(await check(app, list, 200)).toMatchObject({ items: [] });
    await check(app, entry("missing"), 404);
  }
  for (const q of [
    "limit=0",
    "limit=1&limit=2",
    "view=scheduled",
    "extra=1",
    "after=bogus",
    "after=",
    "after=" + "x".repeat(4097),
  ]) {
    const body = await check(app, list + "?" + q, 422);
    if (q.startsWith("after")) expect(body.error.details.issues[0].path).toBe("/after");
  }
  for (const url of [list, path]) {
    actor = admin;
    await check(app, url, 403, {
      headers: { authorization: "Bearer import", cookie: "session=valid" },
    });
    actor = null;
    await check(app, url, 401);
  }
});

test("GET rejects stale and cross-view continuations", async () => {
  const { app, store } = await fixture();
  const paths = [await create(app, "a"), await create(app, "b")];
  for (const path of paths) {
    const id = path.split("/")[5]!;
    const saved = await store.publicationSchedules.store({
      entryId: id,
      expectedVersion: null,
      scheduleId: id,
      version: "v",
      requestedAt: 100,
      now: 1,
      command: {
        operation: "schedule",
        actorId: admin.id,
        requestKey: "secret",
        inputDigest: "private",
      },
    });
    expect(saved.kind).toBe("stored");
  }
  const page = await check(app, list + "?limit=1", 200);
  const after = String(page.nextCursor);
  expect(page.items).toHaveLength(1);
  expect(JSON.stringify(page)).not.toMatch(/secret|private/);
  await check(app, list + "?view=results&after=" + after, 422);
  await store.publicationSchedules.cancel({
    entryId: page.items[0].entryId,
    expectedVersion: "v",
    version: "new",
    now: 2,
    command: {
      operation: "cancel",
      actorId: admin.id,
      requestKey: "cancel",
      inputDigest: "digest",
    },
  });
  const stale = await check(app, list + "?after=" + after, 422);
  expect(stale).toEqual(await check(app, list + "?after=invalid", 422));
});

const command = {
  expectedRevision: 1,
  expectedVersion: null,
  requestedAt: "2030-01-01T00:00:00.000Z",
  acknowledgeLatest: true,
};
function write(
  body: unknown = command,
  key = "private-key",
  headers: Record<string, string> = {},
  method = "PUT",
) {
  return {
    method,
    headers: {
      "content-type": "application/json",
      ...(key ? { "idempotency-key": key } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  };
}
test("a paused session can replay and cancel, subject to current authority", async () => {
  let actor: Actor | "request-denied" | null = admin;
  let intake = false;
  const { app, logs } = await fixture({
    scheduleIntake: () => intake,
    resolveActor: async () => actor,
  });
  const path = await create(app);
  await check(app, path, 503, write());
  await check(app, entry("missing"), 404, write());
  intake = true;
  for (const init of [
    write(command, ""),
    write(command, "x", { "if-match": '"2"' }),
    write(command, "x", { "if-match": 'W/"1"' }),
    write({ ...command, expectedVersion: undefined }),
    write({ ...command, acknowledgeLatest: false }),
    write({ ...command, requestedAt: "1970-01-01T00:00:00.001Z" }),
    write({ expectedVersion: null }, "cancel", {}, "DELETE"),
  ])
    await check(app, path, 422, init);
  const accepted = await check(app, path, 200, write());
  expect(accepted.schedule.state).toBe("pending");
  expect(await check(app, path, 200)).toEqual(accepted);
  intake = false;
  await check(
    app,
    path,
    200,
    write({ ...command, expectedRevision: undefined }, "private-key", { "if-match": '"1"' }),
  );
  await check(app, path, 409, write({ ...command, requestedAt: "2031-01-01T00:00:00.000Z" }));
  const cancel = write({ expectedVersion: accepted.version }, "cancel", {}, "DELETE");
  for (const init of [write(), cancel]) {
    for (actor of [editor, { ...editor, role: "viewer" }, "request-denied"] as const)
      await check(app, path, 403, init);
    actor = null;
    await check(app, path, 401, init);
    actor = admin;
    await check(app, path, 403, {
      ...init,
      headers: { ...init.headers, authorization: "Bearer import" },
    });
  }
  const result = await check(app, path, 200, cancel);
  expect(result.schedule).toMatchObject({ state: "cancelled", reason: "manual" });
  expect(await check(app, path, 200, cancel)).toEqual(result);
  await check(app, path, 409, write());
  expect(JSON.stringify(logs)).not.toMatch(/private-key|2030-01-01|acknowledgeLatest/);
});

test("the same key from another publisher replaces the schedule and transfers attribution", async () => {
  let actor = admin;
  const { app, sqlite } = await fixture({
    scheduleIntake: () => true,
    resolveActor: async () => actor,
  });
  const path = await create(app);
  const original = await check(app, path, 200, write());
  actor = testActor("admin", "second");
  sqlite.connection
    .prepare(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, 'Second publisher', 'second@lace.test', 1, 'admin', 0, 1, 1)",
    )
    .run(actor.id);
  const replacement = await check(
    app,
    path,
    200,
    write({ ...command, expectedVersion: original.version }),
  );
  expect(replacement.version).not.toBe(original.version);
  expect(replacement.schedule.scheduler).toEqual({ id: actor.id, displayName: "Second publisher" });
  await check(
    app,
    path,
    409,
    write({ expectedVersion: replacement.version }, "private-key", {}, "DELETE"),
  );
  actor = admin;
  await check(app, path, 409, write());
  const cancelled = await check(
    app,
    path,
    200,
    write({ expectedVersion: replacement.version }, "cancel", {}, "DELETE"),
  );
  expect(cancelled.schedule.scheduler).toEqual(replacement.schedule.scheduler);
});
