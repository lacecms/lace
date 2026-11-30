import { expect, test, vi } from "vitest";
import { testActor } from "@lacecms/test-utils";
import { admin, fixture, json } from "../test-support/app-harness.js";

test("request completion isolates committed mutations and excludes submitted data", async () => {
  const { app, content, logs } = await fixture({
    maxBodyBytes: 1024,
    resolveActor: async (request) => (request.headers.has("cookie") ? testActor("viewer") : admin),
  });
  const call = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
    method = "POST",
  ) =>
    json(app, path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const create = async (slug: string) => {
    const { body, response } = await call("/api/v1/admin/models/posts/entries", {
      title: "private-title-sentinel",
      fields: { author: "private-draft-sentinel" },
      blocks: [],
      slug,
    });
    expect(response.status).toBe(201);
    return body.id as string;
  };
  const left = await create("left");
  const right = await create("right");
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const project = content.projectPublicationResult.bind(content);
  vi.spyOn(content, "projectPublicationResult").mockImplementation(async (input) => {
    if (input.result.entry.id === left) {
      entered.resolve();
      await resume.promise;
    }
    return project(input);
  });
  const publish = (id: string, query = "") =>
    call(
      `/api/v1/admin/entries/${id}/publish${query}`,
      { expectedRevision: 1 },
      { "idempotency-key": "private-key-sentinel" },
    );
  const firstRequest = publish(left, "?debug=private-query-sentinel");
  let second;
  let rejected;
  try {
    await Promise.race([
      entered.promise,
      firstRequest.then(() => {
        throw new Error("The first publication finished before projection");
      }),
    ]);
    second = await publish(right);
    const path = `/api/v1/admin/entries/${right}`;
    rejected = await Promise.all([
      call(`${path}/publish`, { expectedRevision: "private-input-sentinel" }),
      call(
        `${path}/draft`,
        { title: "private-stale-sentinel", blocks: [], fields: {}, expectedRevision: 9 },
        {},
        "PUT",
      ),
      call(`${path}/publish`, { expectedRevision: 1 }, { cookie: "private-cookie-sentinel" }),
    ]);
  } finally {
    resume.resolve();
  }
  const first = await firstRequest;
  const requestLog = (response: Response) => {
    const matches = logs.filter((log) => log.requestId === response.headers.get("x-request-id"));
    expect(matches).toHaveLength(1);
    return matches[0]!;
  };
  const firstLog = requestLog(first.response);
  const secondLog = requestLog(second.response);
  expect(firstLog.eventId).toBeTypeOf("string");
  for (const [id, result, log, version] of [
    [left, first, firstLog, 1],
    [right, second, secondLog, 2],
  ] as const) {
    expect(result.response.status).toBe(200);
    expect(result.body.build).toEqual({ status: "queued", targetVersion: version });
    expect(result.body).not.toHaveProperty("eventId");
    expect(log).toEqual({
      requestId: result.response.headers.get("x-request-id"),
      actorId: admin.id,
      durationMs: expect.any(Number),
      path: `/api/v1/admin/entries/${id}/publish`,
      method: "POST",
      status: 200,
      operation: "publish",
      modelKey: "posts",
      entryId: id,
      mutationOutcome: "committed",
      eventId: firstLog.eventId,
      targetVersion: version,
    });
  }
  const replay = requestLog((await publish(left)).response);
  expect(replay).toMatchObject({
    operation: "publish",
    entryId: left,
    mutationOutcome: "replayed",
  });
  expect(replay).not.toHaveProperty("eventId");
  expect(replay).not.toHaveProperty("targetVersion");

  for (const [index, { response }] of rejected.entries()) {
    const log = requestLog(response);
    expect(log).toMatchObject({ status: [422, 409, 403][index] });
    expect(
      Object.keys(log)
        .filter((key) => key !== "actorId")
        .sort(),
    ).toEqual(["durationMs", "method", "path", "requestId", "status"]);
  }
  expect(JSON.stringify(logs)).not.toMatch(/private-\w+-sentinel/);
});
