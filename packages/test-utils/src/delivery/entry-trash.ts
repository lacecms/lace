import { defineCollection, defineConfig } from "@lacecms/config";
import { field } from "@lacecms/content";
import {
  adminContentEntrySchema,
  errorEnvelopeSchema,
  mediaDetailSchema,
  mediaMetadataSchema,
  referenceTargetStatusesSchema,
  restoreTrashEntryResultSchema,
  trashListPageSchema,
  trashRevisionHeaderSchema,
} from "@lacecms/contracts";
import * as v from "valibot";
import type { ExpectStatic } from "vitest";
import { animatedGifFixture } from "../shared/gif.js";

export function trashRestConfig() {
  return defineConfig({
    content: [
      defineCollection({
        key: "notes",
        label: "Notes",
        version: 1,
        fields: {
          cover: field.media(),
          related: field.reference({ models: ["notes"] }),
        },
      }),
      defineCollection({ key: "other", label: "Other", version: 1 }),
    ],
    trash: { retentionDays: 7 },
  });
}

interface TrashRestFixture {
  readonly request: (path: string, init?: RequestInit) => Promise<Response>;
  readonly setRole: (role: "admin" | "editor" | "viewer") => Promise<void>;
}

export async function assertEntryTrashRest(
  { request, setRole }: TrashRestFixture,
  expect: ExpectStatic,
): Promise<void> {
  const base = "/api/v1/admin";
  const trash = `${base}/trash`;
  const entry = (id: string) => `${base}/entries/${id}`;
  const json = (method: string, body: unknown): RequestInit => ({
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  const privateResponse = async (path: string, status: number, init?: RequestInit) => {
    const response = await request(path, init);
    expect(response.status, `${init?.method ?? "GET"} ${path}`).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response;
  };
  const failure = async (path: string, status: number, code: string, init?: RequestInit) => {
    const response = await privateResponse(path, status, init);
    expect(response.headers.get("Trash-Revision")).toBeNull();
    const body = v.parse(errorEnvelopeSchema, await response.json());
    expect(body.error.code).toBe(code);
    return body.error;
  };
  const create = async (title: string, fields: Record<string, string> = {}, model = "notes") => {
    const response = await request(
      `${base}/models/${model}/entries`,
      json("POST", { title, fields, blocks: [] }),
    );
    expect(response.status).toBe(201);
    return v.parse(adminContentEntrySchema, await response.json());
  };
  const move = async (id: string, revision: number) => {
    const response = await privateResponse(entry(id), 204, {
      method: "DELETE",
      headers: { "if-match": `"${revision}"` },
    });
    expect(await response.text()).toBe("");
    const retainedRevision = v.parse(
      trashRevisionHeaderSchema,
      response.headers.get("Trash-Revision"),
    );
    expect(retainedRevision).toBe(revision + 1);
    return retainedRevision;
  };
  const list = async (suffix = "") =>
    v.parse(trashListPageSchema, await (await privateResponse(trash + suffix, 200)).json());

  await failure(trash, 401, "AUTHENTICATION_REQUIRED", { headers: { cookie: "" } });
  await failure(trash, 403, "AUTHORIZATION_DENIED", {
    headers: { authorization: "Bearer ignored-on-session-only-route" },
  });
  for (const suffix of ["?q=a&q=b", "?cursor=forged", "?limit=0", "?limit=101", "?after=old"]) {
    await failure(trash + suffix, 422, "VALIDATION_FAILED");
  }
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(animatedGifFixture())], { type: "image/gif" }),
    "cover.gif",
  );
  const uploaded = await request(`${base}/media`, { method: "POST", body: form });
  expect(uploaded.status).toBe(201);
  const media = v.parse(mediaMetadataSchema, await uploaded.json());
  const mediaPath = `${base}/media/${media.id}`;
  const usage = async () =>
    v.parse(mediaDetailSchema, await (await privateResponse(mediaPath, 200)).json());

  const dependency = await create("Dependency");
  const title = "Private %_ saved draft";
  const note = await create(title, { related: dependency.id, cover: media.id });
  const other = await create("Other %_ collection", {}, "other");
  const retained = `${trash}/${note.id}`;
  const restore = `${retained}/restore`;

  await failure(entry(note.id), 422, "VALIDATION_FAILED", {
    ...json("DELETE", { expectedRevision: note.draft.revision }),
    headers: { "content-type": "application/json", "if-match": '"7"' },
  });
  const deletedRevision = await move(note.id, note.draft.revision);
  await move(dependency.id, dependency.draft.revision);
  await move(other.id, other.draft.revision);
  await failure(
    entry(note.id),
    404,
    "NOT_FOUND",
    json("DELETE", { expectedRevision: deletedRevision }),
  );
  expect((await request(entry(note.id))).status).toBe(404);

  const first = await list("?q=%25_&limit=1");
  expect(first).toMatchObject({ total: 3, cleanup: "enabled", items: [expect.anything()] });
  expect(first.nextCursor).toBeTypeOf("string");
  const cursor = encodeURIComponent(first.nextCursor!);
  const second = await list(`?q=%25_&limit=1&cursor=${cursor}`);
  expect([...first.items, ...second.items].map(({ entryId }) => entryId).sort()).toEqual(
    [note.id, other.id].sort(),
  );
  expect(second.nextCursor).toBeUndefined();
  await failure(`${trash}?q=%25_&modelKey=notes&cursor=${cursor}`, 422, "VALIDATION_FAILED");
  const filtered = await list("?q=private%20%25_&modelKey=notes");
  expect(filtered.total).toBe(3);
  const [item] = filtered.items;
  expect(filtered.items).toEqual([
    {
      entryId: note.id,
      modelKey: "notes",
      modelLabel: "Notes",
      title,
      revision: deletedRevision,
      deletedBy: { id: expect.any(String), displayName: expect.any(String) },
      deletedAt: expect.any(String),
      purgeAt: expect.any(String),
    },
  ]);
  expect(Date.parse(item!.purgeAt!) - Date.parse(item!.deletedAt)).toBe(7 * 86_400_000);
  expect(Date.parse(filtered.now)).toBeGreaterThanOrEqual(Date.parse(item!.deletedAt));

  const resolve = async (id: string) => {
    const response = await privateResponse(
      `${base}/reference-targets/resolve`,
      200,
      json("POST", { ids: [id] }),
    );
    return v.parse(referenceTargetStatusesSchema, await response.json())[id];
  };
  expect(await resolve(note.id)).toEqual({ id: note.id, state: "missing", inTrash: true });
  expect(await usage()).toMatchObject({
    usageCount: 1,
    usage: [{ entryId: note.id, title, status: "draft", inTrash: true }],
  });

  await setRole("viewer");
  await failure(trash, 403, "AUTHORIZATION_DENIED");
  await failure(
    restore,
    403,
    "AUTHORIZATION_DENIED",
    json("POST", { expectedRevision: deletedRevision }),
  );
  expect(await resolve(note.id)).toEqual({ id: note.id, state: "missing" });
  expect(await usage()).toMatchObject({ usageCount: 1, usage: [] });

  await setRole("editor");
  await failure(entry(other.id), 404, "NOT_FOUND", json("DELETE", { expectedRevision: 2 }));
  await failure(
    retained,
    403,
    "AUTHORIZATION_DENIED",
    json("DELETE", {
      expectedRevision: deletedRevision,
      confirmation: title,
    }),
  );
  const foreign = json("POST", { expectedRevision: deletedRevision });
  await failure(restore, 403, "AUTHORIZATION_DENIED", {
    ...foreign,
    headers: { ...foreign.headers, origin: "https://foreign.test" },
  });
  for (const malformed of [
    { expectedRevision: 0 },
    { expectedRevision: 1.5 },
    { expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
    { expectedRevision: deletedRevision, extra: title },
    {},
  ]) {
    await failure(restore, 422, "VALIDATION_FAILED", json("POST", malformed));
  }
  await failure(restore, 422, "VALIDATION_FAILED", {
    ...json("POST", {}),
    body: '{"expectedRevision":',
  });
  await failure(restore, 409, "CONTENT_REVISION_CONFLICT", json("POST", { expectedRevision: 1 }));
  const restored = v.parse(
    restoreTrashEntryResultSchema,
    await (
      await privateResponse(restore, 200, json("POST", { expectedRevision: deletedRevision }))
    ).json(),
  );
  expect(restored).toMatchObject({
    entry: { id: note.id, draft: { id: note.draft.id, title, revision: deletedRevision + 1 } },
    warnings: [
      { path: "/fields/related", targetId: dependency.id, reason: "unavailable-reference" },
    ],
  });
  await failure(restore, 404, "NOT_FOUND", json("POST", { expectedRevision: deletedRevision }));

  const laterRevision = await move(note.id, restored.entry.draft.revision);
  await failure(
    restore,
    409,
    "CONTENT_REVISION_CONFLICT",
    json("POST", { expectedRevision: deletedRevision }),
  );
  await setRole("admin");
  await failure(
    retained,
    409,
    "CONTENT_REVISION_CONFLICT",
    json("DELETE", {
      expectedRevision: deletedRevision,
      confirmation: title,
    }),
  );
  for (const confirmation of [` ${title}`, title.toLowerCase(), undefined]) {
    const error = await failure(
      retained,
      422,
      "VALIDATION_FAILED",
      json("DELETE", {
        expectedRevision: laterRevision,
        confirmation,
      }),
    );
    expect(error.details?.issues).toMatchObject([{ path: "/confirmation" }]);
    expect(JSON.stringify(error)).not.toContain(title);
  }
  expect((await list()).total).toBe(3);
  const purge = json("DELETE", { expectedRevision: laterRevision, confirmation: title });
  expect(await (await privateResponse(retained, 204, purge)).text()).toBe("");
  await failure(retained, 404, "NOT_FOUND", purge);
  expect((await list()).total).toBe(2);
  expect(await resolve(note.id)).toEqual({ id: note.id, state: "missing" });
  expect(await usage()).toMatchObject({ usageCount: 0, usage: [], status: "active" });

  const published = await create("Published note");
  const publication = await request(
    `${entry(published.id)}/publish`,
    json("POST", { expectedRevision: published.draft.revision }),
  );
  expect(publication.status).toBe(200);
  await setRole("editor");
  await failure(
    entry(published.id),
    403,
    "AUTHORIZATION_DENIED",
    json("DELETE", {
      expectedRevision: published.draft.revision,
    }),
  );
  expect((await list()).total).toBe(2);
}
