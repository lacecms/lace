import { contentEntryId, actorId, contentModelKey, unixMilliseconds } from "@lacecms/domain";
import type {
  PreviewCommandPort,
  PreviewReadPort,
  PublicContentReadPort,
} from "@lacecms/application";
import {
  buildTokenCreatedSchema,
  importTokenCreatedSchema,
  adminContentEntrySchema,
  publicationScheduleSchema,
} from "@lacecms/contracts";
import * as v from "valibot";
import type { ExpectStatic } from "vitest";
import { defineCollection, defineConfig } from "@lacecms/config";
import { field } from "@lacecms/content";

export function scheduleRestConfig() {
  return defineConfig({
    content: [
      defineCollection({
        key: "posts",
        route: "/blog/:slug",
        version: 1,
        fields: { body: field.text({ required: true }) },
      }),
    ],
  });
}
export async function assertScheduleOpenApi(response: Response, expect: ExpectStatic) {
  expect(response.status).toBe(200);
  const { paths } = (await response.json()) as {
    paths: Record<
      string,
      Record<
        string,
        { security: unknown; parameters: { name: string }[]; responses: Record<string, unknown> }
      >
    >;
  };
  const entry = paths["/api/v1/admin/entries/{entryId}/publication-schedule"]!;
  const list = paths["/api/v1/admin/publication-schedules"]!.get!;
  for (const op of [entry.get!, entry.put!, entry.delete!, list]) {
    expect(op.security).toEqual([{ session: [] }]);
    expect(op.responses).toHaveProperty("200.content.application/json.schema");
    for (const status of ["401", "403", "422"]) expect(op.responses).toHaveProperty(status);
  }
  for (const op of [entry.put!, entry.delete!]) {
    expect(op.parameters).toContainEqual(
      expect.objectContaining({ name: "Idempotency-Key", required: true }),
    );
    expect(op.responses).toHaveProperty("409");
  }
  expect(entry.put!.responses).toHaveProperty("503");
  expect(entry.put!.parameters).toContainEqual(
    expect.objectContaining({ name: "If-Match", required: false }),
  );
  expect(list.parameters).toContainEqual(
    expect.objectContaining({ name: "limit", schema: expect.objectContaining({ default: "50" }) }),
  );
  expect(list.parameters).toContainEqual(
    expect.objectContaining({
      name: "view",
      schema: expect.objectContaining({ enum: ["pending", "results"] }),
    }),
  );
}

interface ScheduleFixture {
  request(path: string, init?: RequestInit): Promise<Response>;
  clock: { now(): number; advanceBy(ms: number): number };
  pause(processing?: boolean): void;
  process(id: string): Promise<string>;
  repository: PublicContentReadPort & { preview: PreviewCommandPort & PreviewReadPort };
  sql: {
    all(sql: string): Promise<readonly unknown[]>;
    run(sql: string, ...params: unknown[]): Promise<void>;
  };
}

export async function assertScheduleRest(fixture: ScheduleFixture, expect: ExpectStatic) {
  const { request, clock, sql } = fixture;
  const base = "/api/v1/admin";
  const write = (
    method: string,
    body: unknown,
    key?: string,
    headers: Record<string, string> = {},
  ): RequestInit => ({
    method,
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      ...(key ? { "idempotency-key": key } : {}),
      ...headers,
    },
  });
  const draft = (slug: string, valid = true) => ({
    title: slug,
    slug,
    fields: valid ? { body: "value" } : {},
    blocks: [],
  });
  const create = async (slug: string, valid = true) => {
    const response = await request(
      base + "/models/posts/entries",
      write("POST", draft(slug, valid)),
    );
    expect(response.status).toBe(201);
    return base + "/entries/" + v.parse(adminContentEntrySchema, await response.json()).id;
  };
  const call = async (path: string, init?: RequestInit, status = 200) => {
    const response = await request(path + "/publication-schedule", init);
    const body: unknown = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    if (status !== 200) expect(body).not.toHaveProperty("schedule");
    return body;
  };
  const read = async (path: string, init?: RequestInit) =>
    v.parse(publicationScheduleSchema, await call(path, init));
  const post = await create("article");
  const other = await create("other");
  const invalid = await create("incomplete", false);
  const time = (offset: number) => new Date(clock.now() + offset).toISOString();
  const input = {
    expectedRevision: 1,
    expectedVersion: null,
    requestedAt: time(1000),
    acknowledgeLatest: true,
  };
  const put = write("PUT", input, "original");
  await call(invalid, put, 422);
  await call(post, write("PUT", input, "original", { origin: "https://untrusted.invalid" }), 403);
  await call(post, write("PUT", input, "original", { authorization: "Bearer import" }), 403);
  await call(post, write("PUT", input, "original", { "if-match": '"2"' }), 422);
  for (const change of [
    { requestedAt: time(0) },
    { requestedAt: time(-1) },
    { acknowledgeLatest: false },
  ]) {
    await call(post, write("PUT", { ...input, ...change }, "invalid"), 422);
  }
  expect((await read(post)).schedule).toBeNull();
  const live = await request(
    post + "/publish",
    write("POST", { expectedRevision: 1 }, "immediate"),
  );
  expect(live.status).toBe(200);
  const build = await request(base + "/api-tokens", write("POST", { name: "export" }));
  const buildToken = v.parse(buildTokenCreatedSchema, await build.json()).token;
  const delegated = await request(
    base + "/import-tokens",
    write("POST", { name: "import", expiresInDays: 1, allowPublish: true }),
  );
  const importToken = v.parse(importTokenCreatedSchema, await delegated.json()).token;
  const auth = (token: string) => ({ headers: { authorization: "Bearer " + token } });
  const entry = await request(post);
  const original = v.parse(adminContentEntrySchema, await entry.json());
  const id = contentEntryId(original.id);
  const { repository } = fixture;
  const { preview } = repository;
  const admitted = await preview.admitPreview({
    ...(await preview.previewCaptureFence()),
    entryId: id,
    id: "sp3-preview",
    actorId: actorId(original.updatedBy.id),
    idempotencyKey: "preview",
    expectedRevision: 1,
    draftSnapshotId: original.draft.id,
    modelKey: contentModelKey("posts"),
    path: "/blog/article",
    source: { commit: "a".repeat(40), executor: "fixture" },
    projection: { fields: { body: "value" }, blocks: [], mediaReferences: [], internalLinks: [] },
    now: unixMilliseconds(clock.now()),
  });
  expect(admitted.kind).toBe("admitted");
  const output = async () => {
    const delivered = await request("/api/v1/public/collections/posts/article");
    const exported = await request("/api/v1/public/build-export", auth(buildToken));
    expect([delivered.status, exported.status]).toEqual([200, 200]);
    return {
      public: (await delivered.json()) as unknown,
      export: (await exported.json()) as unknown,
      version: await repository.publishedContentVersion(),
      preview: await preview.currentPreview(id, unixMilliseconds(clock.now())),
      work: await sql.all(
        "select id,json_extract(payload_json,'$.targetVersion') as targetVersion from outbox_events order by id",
      ),
    };
  };
  const before = await output();
  const first = await read(post, put);
  const reloaded = await request(post);
  expect(reloaded.headers.get("etag")).toBe(entry.headers.get("etag"));
  expect(await reloaded.json()).toEqual(original);
  expect(await (await request(post, auth(importToken))).json()).toEqual(original);
  await call(post, auth(importToken), 403);
  await call(post, auth(buildToken), 403);
  expect(await output()).toEqual(before);
  expect(first.schedule?.state).toBe("pending");
  expect(await read(post)).toEqual(first);
  const independent = await read(other, put);
  expect(independent.version).not.toBe(first.version);
  await call(post, write("PUT", { ...input, requestedAt: time(3000) }, "original"), 409);
  await sql.run("update user set role='editor'");
  await call(post, put, 403);
  expect(await read(post)).toEqual(first);
  await sql.run("update user set role='admin'");
  const replacements = [2000, 3000].map((offset) =>
    write(
      "PUT",
      { ...input, expectedVersion: first.version, requestedAt: time(offset) },
      "replace-" + offset,
    ),
  );
  const race = await Promise.all(
    replacements.map((init) => request(post + "/publication-schedule", init)),
  );
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = await read(post);
  expect(await race.find((r) => r.status === 200)!.json()).toEqual(winner);
  const retry = replacements[race.findIndex((r) => r.status === 200)]!;
  const saved = await request(
    post + "/draft",
    write("PUT", { ...draft("article"), title: "Later edit", expectedRevision: 1 }),
  );
  expect(saved.status).toBe(200);
  await call(post, write("PUT", { ...input, expectedVersion: winner.version }, "stale-draft"), 409);
  expect(await read(post)).toEqual(winner);
  fixture.pause();
  await call(
    other,
    write("PUT", { ...input, expectedVersion: independent.version }, "paused"),
    503,
  );
  const cancel = write("DELETE", { expectedVersion: independent.version }, "cancel");
  const cancelled = await read(other, cancel);
  expect(cancelled.schedule?.state).toBe("cancelled");
  expect(await read(other, cancel)).toEqual(cancelled);
  await call(other, put, 409);
  expect(await output()).toEqual(before);
  clock.advanceBy(4000);
  expect(await fixture.process(winner.schedule!.scheduleId)).toBe("published");
  const receipt = await read(post);
  expect(receipt.schedule).toMatchObject({ state: "published", revision: 2 });
  const after = await output();
  expect(after.version).toBe(before.version + 1);
  expect(after.preview?.state).toBe("invalidated");
  for (const dto of [after.public, after.export]) {
    expect(JSON.stringify(dto)).toContain("Later edit");
    expect(JSON.stringify(dto)).not.toMatch(/scheduleId|intakeEnabled|scheduler|requestedAt/);
  }
  expect(
    after.work.filter((row) => v.is(v.object({ targetVersion: v.literal(after.version) }), row)),
  ).toHaveLength(1);
  expect(await read(post, retry)).toEqual(receipt);
  expect(await output()).toEqual(after);
  await call(post, write("DELETE", { expectedVersion: winner.version }, "too-late"), 409);
  expect(await read(post)).toEqual(receipt);
}

export async function assertScheduleRecovery(
  fixture: ScheduleFixture & { abandon(id: string): Promise<unknown> },
  expect: ExpectStatic,
) {
  const { request, clock, sql, repository } = fixture;
  const due = new Date(clock.now());
  due.setUTCDate(due.getUTCDate() + 1);
  due.setUTCHours(9, 0, 0, 0);
  const at = (minutes: number) => clock.advanceBy(due.getTime() + minutes * 60000 - clock.now());
  at(-5);
  const base = "/api/v1/admin";
  const write = (method: string, body: unknown, key: string) => ({
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", "idempotency-key": key },
  });
  const draft = (slug: string) => ({ title: slug, slug, fields: { body: "original" }, blocks: [] });
  async function create(slug: string, minutes = 0) {
    const response = await request(
      base + "/models/posts/entries",
      write("POST", draft(slug), slug),
    );
    const path = base + "/entries/" + v.parse(adminContentEntrySchema, await response.json()).id;
    const resource = path + "/publication-schedule";
    const pending = await request(
      resource,
      write(
        "PUT",
        {
          expectedVersion: null,
          expectedRevision: 1,
          acknowledgeLatest: true,
          requestedAt: new Date(due.getTime() + minutes * 60000).toISOString(),
        },
        slug,
      ),
    );
    const { schedule, version } = v.parse(publicationScheduleSchema, await pending.json());
    return {
      path,
      resource,
      id: schedule!.scheduleId,
      version,
      read: async () => v.parse(publicationScheduleSchema, await (await request(resource)).json()),
    };
  }
  const target = await create("delayed");
  const unwanted = await create("cancel");
  const revoked = await create("revoked", 6);
  const before = await repository.publishedContentVersion();
  at(0);
  await fixture.abandon(target.id);
  fixture.pause(false);
  at(3);
  const saved = await request(
    target.path + "/draft",
    write("PUT", { ...draft("delayed"), title: "Saved at 09:03", expectedRevision: 1 }, "save"),
  );
  expect(saved.status).toBe(200);
  at(5);
  await fixture.process(target.id);
  const review = () =>
    sql.all(`SELECT s.entry_id, s.schedule_id, s.scheduler_id, s.requested_at,
       s.process_at, s.notify_at, s.attempts, s.lease_until
FROM entry_publication_schedules AS s
JOIN content_entries AS e ON e.id = s.entry_id
WHERE s.state = 'pending' AND e.deleted_at IS NULL
ORDER BY s.requested_at, s.schedule_id;`);
  const rows = await review();
  expect(rows).toHaveLength(3);
  expect(rows).toContainEqual(
    expect.objectContaining({ schedule_id: target.id, attempts: 1, requested_at: due.getTime() }),
  );
  expect(await review()).toEqual(rows);
  expect(await target.read()).toMatchObject({
    intakeEnabled: false,
    version: target.version,
    schedule: { state: "pending" },
  });
  const cancel = await request(
    unwanted.resource,
    write("DELETE", { expectedVersion: unwanted.version }, "stop"),
  );
  expect(cancel.status).toBe(200);
  expect(await repository.publishedContentVersion()).toBe(before);
  fixture.pause(true);
  await fixture.process(target.id);
  await fixture.process(unwanted.id);
  expect((await unwanted.read()).schedule?.state).toBe("cancelled");
  expect((await target.read()).schedule).toMatchObject({
    state: "published",
    revision: 2,
    requestedAt: due.toISOString(),
    completedAt: new Date(clock.now()).toISOString(),
    targetVersion: before + 1,
  });
  expect(
    JSON.stringify(await (await request("/api/v1/public/collections/posts/delayed")).json()),
  ).toContain("Saved at 09:03");
  at(6);
  await sql.run("update user set role='editor'");
  await fixture.process(revoked.id);
  expect((await revoked.read()).schedule).toMatchObject({
    state: "failed",
    reason: "authority_lost",
  });
  expect(await repository.publishedContentVersion()).toBe(before + 1);
  expect(
    await sql.all(
      "select id from outbox_events where type='site.build.requested' and json_extract(payload_json,'$.targetVersion')=" +
        (before + 1),
    ),
  ).toHaveLength(1);
}
