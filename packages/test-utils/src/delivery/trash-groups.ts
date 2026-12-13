import { defineCollection, defineConfig } from "@lacecms/config";
import { encodeEntryLink, field } from "@lacecms/content";
import {
  adminContentEntrySchema,
  errorEnvelopeSchema,
  trashGroupPageSchema,
  trashGroupReceiptSchema,
  trashReviewSchema,
} from "@lacecms/contracts";
import * as v from "valibot";
import type { ExpectStatic } from "vitest";

export function trashGroupRestConfig() {
  return defineConfig({
    content: [
      defineCollection({
        key: "notes",
        route: "/notes/:slug",
        version: 1,
        fields: { related: field.reference({ models: ["notes"] }), url: field.url() },
      }),
      defineCollection({ key: "other", version: 1 }),
    ],
  });
}

type Requester = (path: string, init?: RequestInit) => Promise<Response>;
interface TrashGroupRestFixture {
  readonly request: Requester;
  readonly editorRequest: Requester;
  readonly advanceTime: (milliseconds: number) => void;
  readonly abandonLease: (groupId: string) => Promise<void>;
  readonly runWorker: () => Promise<unknown>;
}

export async function assertTrashGroupsRest(
  { request, editorRequest, advanceTime, abandonLease, runWorker }: TrashGroupRestFixture,
  expect: ExpectStatic,
): Promise<void> {
  const base = "/api/v1/admin";
  const reviews = `${base}/trash/reviews`;
  const groups = `${base}/trash/groups`;
  const entry = (id: string) => `${base}/entries/${id}`;
  const group = (id: string) => `${groups}/${id}`;
  const key = "trash-request-key";
  const headers = { "idempotency-key": key };
  const json = (
    method: string,
    body: unknown,
    extra: Record<string, string> = {},
  ): RequestInit => ({
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...extra },
  });
  const privateResponse = async (
    path: string,
    status: number,
    init?: RequestInit,
    send = request,
  ) => {
    const response = await send(path, init);
    expect(response.status, `${init?.method ?? "GET"} ${path}`).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response;
  };
  const failure = async (
    path: string,
    status: number,
    code: string,
    init?: RequestInit,
    send = request,
  ) => {
    const body = await (await privateResponse(path, status, init, send)).text();
    expect(v.parse(errorEnvelopeSchema, JSON.parse(body)).error.code).toBe(code);
    expect(body).not.toMatch(/Private note|unacknowledged secret|trash-request-key/u);
  };
  const review = async (input: unknown, send = request) =>
    v.parse(
      trashReviewSchema,
      await (await privateResponse(reviews, 200, json("POST", input), send)).json(),
    );
  const receipt = async (status: number, init: RequestInit, send = request) =>
    v.parse(
      trashGroupReceiptSchema,
      await (await privateResponse(groups, status, init, send)).json(),
    );
  const status = async (id: string, suffix = "", send = request) =>
    v.parse(
      trashGroupPageSchema,
      await (await privateResponse(group(id) + suffix, 200, undefined, send)).json(),
    );
  const create = async (title: string, fields: Record<string, string> = {}, model = "notes") => {
    const slug = model === "notes" ? title.toLowerCase().replaceAll(" ", "-") : undefined;
    const response = await request(
      `${base}/models/${model}/entries`,
      json("POST", { title, slug, fields, blocks: [] }),
    );
    expect(response.status).toBe(201);
    return v.parse(adminContentEntrySchema, await response.json());
  };

  await failure(groups, 401, "AUTHENTICATION_REQUIRED", { headers: { ...headers, cookie: "" } });
  await failure(groups, 403, "AUTHORIZATION_DENIED", {
    headers: { ...headers, authorization: "Bearer not-a-session" },
  });
  await failure(groups, 422, "VALIDATION_FAILED");
  await failure(groups, 422, "VALIDATION_FAILED", {
    headers: { "idempotency-key": "alpha, beta" },
  });
  await failure(`${groups}?requestKey=${key}`, 422, "VALIDATION_FAILED");
  await failure(
    reviews,
    403,
    "AUTHORIZATION_DENIED",
    json("POST", { action: "empty" }, { origin: "https://foreign.test" }),
  );
  await failure(reviews, 422, "VALIDATION_FAILED", { ...json("POST", {}), body: '{"action":' });

  const draft = await create("Private note");
  const publication = await create("Publication");
  const other = await create("Another collection", {}, "other");
  const source = await create("Link source", { url: encodeEntryLink(publication.id) });
  await create("Draft referring to the target", { related: publication.id });
  for (const id of [publication.id, source.id]) {
    expect(
      (await request(`${entry(id)}/publish`, json("POST", { expectedRevision: 1 }))).status,
    ).toBe(200);
  }
  const row = { entryId: draft.id, expectedRevision: 1 };
  const selection = [row, { entryId: publication.id, expectedRevision: 1 }];
  const move = { action: "move", modelKey: "notes", selection };
  for (const input of [
    { action: "purge" },
    { action: "empty", modelKey: "notes" },
    { action: "empty", selection: [] },
    { action: "restore", modelKey: "notes", selection },
    { ...move, modelKey: undefined },
    { ...move, selection: [row, { ...row, expectedRevision: 2 }] },
    { ...move, selection: [{ ...row, expectedRevision: 0 }] },
    { ...move, selection: [row, { entryId: other.id, expectedRevision: 1 }] },
    {
      ...move,
      selection: Array.from({ length: 101 }, (_, index) => ({ ...row, entryId: String(index) })),
    },
  ]) {
    await failure(reviews, 422, "VALIDATION_FAILED", json("POST", input));
  }
  await failure(reviews, 403, "AUTHORIZATION_DENIED", json("POST", move), editorRequest);
  const reviewed = await review(move);
  const unused = await review(move);
  expect(reviewed).toMatchObject({
    action: "move",
    modelKey: "notes",
    total: 2,
    draftCount: 1,
    publishedCount: 1,
    rows: [
      {
        ...row,
        title: "Private note",
        publishedSnapshotId: null,
      },
      {
        entryId: publication.id,
        publishedSnapshotId: expect.any(String),
        typedReferences: { draftUseCount: 1, receipt: expect.any(String) },
        urlLinks: { publishedVisibleCount: 1, receipt: expect.any(String) },
      },
    ],
  });
  if (reviewed.action !== "move") throw new Error("Missing move review.");
  const baseConfirmation = { reviewId: reviewed.reviewId, confirmed: true };
  const draftConsent = {
    entryId: publication.id,
    draftReferences: {
      receipt: reviewed.rows[1]!.typedReferences.receipt!,
      acknowledgeDraftReferences: true,
    },
  };
  const linkConsent = {
    entryId: publication.id,
    publishedLinks: {
      receipt: reviewed.rows[1]!.urlLinks.receipt,
      acknowledgePublishedLinks: true,
    },
  };
  const acknowledgment = { ...draftConsent, ...linkConsent };
  const confirmation = { ...baseConfirmation, acknowledgments: [acknowledgment] };
  for (const input of [
    baseConfirmation,
    { ...confirmation, confirmed: false },
    { ...confirmation, confirmation: "DELETE" },
    { ...confirmation, confirmation: "unacknowledged secret" },
    { ...confirmation, acknowledgments: [draftConsent] },
    { ...confirmation, acknowledgments: [linkConsent] },
    { ...confirmation, acknowledgments: [acknowledgment, acknowledgment] },
    { ...confirmation, acknowledgments: [{ entryId: draft.id }] },
  ]) {
    await failure(groups, 422, "VALIDATION_FAILED", json("POST", input, headers));
  }
  await failure(groups, 422, "VALIDATION_FAILED", json("POST", confirmation));
  await failure(
    `${groups}?confirmation=DELETE`,
    422,
    "VALIDATION_FAILED",
    json("POST", confirmation, headers),
  );
  expect((await request(entry(draft.id))).status).toBe(200);
  await failure(groups, 404, "NOT_FOUND", { headers });

  // Discard the admission response to simulate the client losing the acknowledgment.
  await (await privateResponse(groups, 202, json("POST", confirmation, headers))).body?.cancel();
  const admitted = await receipt(200, { headers });
  const pending = await status(admitted.groupId, "?limit=1");
  expect(pending).toMatchObject({
    total: 2,
    completed: 0,
    counts: { pending: 2 },
    closedAt: null,
    build: null,
  });
  expect(pending.items).toMatchObject([{ entryId: draft.id, ordinal: 0, status: "pending" }]);
  expect(pending.nextCursor).toBeTypeOf("string");
  const cursor = encodeURIComponent(pending.nextCursor!);
  expect((await status(admitted.groupId, `?cursor=${cursor}&limit=1`)).items).toMatchObject([
    { entryId: publication.id, ordinal: 1, status: "pending" },
  ]);
  for (const suffix of ["?cursor=invalid", "?limit=0", "?limit=1&limit=2", "?requestKey=leak"]) {
    await failure(group(admitted.groupId) + suffix, 422, "VALIDATION_FAILED");
  }
  await failure(groups, 404, "NOT_FOUND", { headers }, editorRequest);
  await failure(group(admitted.groupId), 404, "NOT_FOUND", undefined, editorRequest);

  advanceTime(15 * 60_000);
  await failure(
    groups,
    409,
    "TRASH_REVIEW_EXPIRED",
    json("POST", { ...confirmation, reviewId: unused.reviewId }, { "idempotency-key": "unused" }),
  );
  expect(await receipt(202, json("POST", confirmation, headers))).toEqual(admitted);
  await failure(
    groups,
    409,
    "TRASH_REQUEST_KEY_CONFLICT",
    json("POST", { ...confirmation, reviewId: unused.reviewId }, headers),
  );
  await runWorker();
  await runWorker();
  // Lose the consumer after both commits but before recording the covering build.
  await abandonLease(admitted.groupId);
  await runWorker();
  expect(await status(admitted.groupId)).toMatchObject({
    completed: 2,
    counts: { moved: 2 },
    closedAt: null,
    build: null,
  });
  advanceTime(5 * 60_000);
  await runWorker();
  const completed = await status(admitted.groupId);
  expect(completed).toMatchObject({
    total: 2,
    completed: 2,
    counts: { moved: 2, pending: 0 },
    closedAt: expect.any(String),
    build: { eventId: expect.any(String), targetVersion: expect.any(Number) },
    items: [
      { status: "moved", removedPublicVersion: null },
      { status: "moved", removedPublicVersion: expect.any(Number) },
    ],
  });

  const pendingOther = await review({
    action: "move",
    modelKey: "other",
    selection: [{ entryId: other.id, expectedRevision: 1 }],
  });
  expect((await request(entry(other.id), json("DELETE", { expectedRevision: 1 }))).status).toBe(
    204,
  );
  await failure(
    groups,
    409,
    "TRASH_REVIEW_CHANGED",
    json(
      "POST",
      {
        confirmed: true,
        reviewId: pendingOther.reviewId,
      },
      { "idempotency-key": "changed" },
    ),
  );
  const retained = [
    { entryId: draft.id, expectedRevision: 2 },
    { entryId: other.id, expectedRevision: 2 },
  ];

  const empty = await review({ action: "empty" });
  expect(empty).toMatchObject({ total: 3, action: "empty" });
  await failure(
    reviews,
    403,
    "AUTHORIZATION_DENIED",
    json("POST", { action: "purge", selection: retained }),
    editorRequest,
  );
  await failure(
    groups,
    409,
    "TRASH_REVIEW_EXPIRED",
    json(
      "POST",
      {
        confirmed: true,
        reviewId: empty.reviewId,
        confirmation: "DELETE",
      },
      { "idempotency-key": "foreign-review" },
    ),
    editorRequest,
  );
  const emptyKey = { "idempotency-key": "empty" };
  await failure(
    groups,
    422,
    "VALIDATION_FAILED",
    json("POST", { confirmed: true, reviewId: empty.reviewId }, emptyKey),
  );
  const restore = await review({ action: "restore", selection: retained }, editorRequest);
  expect(restore).toMatchObject({
    action: "restore",
    rows: [{ modelKey: "notes" }, { modelKey: "other" }],
  });
  const restoreKey = { "idempotency-key": "restore" };
  const restored = await receipt(
    202,
    json("POST", { confirmed: true, reviewId: restore.reviewId }, restoreKey),
    editorRequest,
  );
  await failure(
    group(restored.groupId) + `?cursor=${cursor}`,
    422,
    "VALIDATION_FAILED",
    undefined,
    editorRequest,
  );
  await failure(group(restored.groupId), 404, "NOT_FOUND");
  await failure(groups, 404, "NOT_FOUND", { headers: restoreKey });
  for (let iteration = 0; iteration < 3; iteration++) await runWorker();
  expect(await status(restored.groupId, "", editorRequest)).toMatchObject({
    action: "restore",
    completed: 2,
    counts: { restored: 2 },
    build: null,
    closedAt: expect.any(String),
  });
  await failure(
    groups,
    409,
    "TRASH_REVIEW_CHANGED",
    json(
      "POST",
      {
        confirmed: true,
        reviewId: empty.reviewId,
        confirmation: "DELETE",
      },
      emptyKey,
    ),
  );

  const purge = await review({
    action: "purge",
    selection: [{ entryId: publication.id, expectedRevision: 2 }],
  });
  const purged = await receipt(
    202,
    json(
      "POST",
      {
        confirmed: true,
        reviewId: purge.reviewId,
        confirmation: "DELETE",
      },
      { "idempotency-key": "purge" },
    ),
  );
  await runWorker();
  await runWorker();
  expect(await status(purged.groupId)).toMatchObject({
    action: "purge",
    completed: 1,
    counts: { purged: 1 },
    build: null,
    closedAt: expect.any(String),
  });

  expect((await request(entry(other.id), json("DELETE", { expectedRevision: 3 }))).status).toBe(
    204,
  );
  const freshEmpty = await review({ action: "empty" });
  expect(freshEmpty).toMatchObject({ action: "empty", total: 1 });
  const emptied = await receipt(
    202,
    json(
      "POST",
      {
        confirmed: true,
        reviewId: freshEmpty.reviewId,
        confirmation: "DELETE",
      },
      emptyKey,
    ),
  );
  await runWorker();
  await runWorker();
  expect(await status(emptied.groupId)).toMatchObject({
    action: "empty",
    total: 1,
    completed: 1,
    counts: { purged: 1 },
    build: null,
    closedAt: expect.any(String),
  });

  const article = await create("Recover");
  const path = entry(article.id);
  const publicPath = "/api/v1/public/collections/notes/recover";
  const publish = async (expectedRevision: number) => {
    expect((await request(path + "/publish", json("POST", { expectedRevision }))).status).toBe(200);
  };
  await publish(1);
  expect(
    (
      await request(
        path + "/draft",
        json("PUT", {
          expectedRevision: 1,
          title: "Saved revision",
          slug: "recover",
          fields: {},
          blocks: [],
        }),
      )
    ).status,
  ).toBe(200);
  expect(await (await request(publicPath)).json()).toMatchObject({ entry: { title: "Recover" } });
  const moved = await privateResponse(path, 204, json("DELETE", { expectedRevision: 2 }));
  expect(moved.headers.get("Trash-Revision")).toBe("3");
  expect((await request(publicPath)).status).toBe(404);
  const recovered = await privateResponse(
    base + "/trash/" + article.id + "/restore",
    200,
    json("POST", { expectedRevision: 3 }),
    editorRequest,
  );
  expect(await recovered.json()).toMatchObject({
    entry: {
      id: article.id,
      draft: { id: article.draft.id, title: "Saved revision", revision: 4 },
    },
    warnings: [],
  });
  expect((await request(publicPath)).status).toBe(404);
  await publish(4);
  expect(await (await request(publicPath)).json()).toMatchObject({
    entry: { title: "Saved revision" },
  });
}
