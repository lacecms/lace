import { expect, test, vi } from "vitest";
import { adminQueryKeys, createAdminClient } from "./admin-client.js";
const empty = {
  now: "2027-01-01T12:00:00.000Z",
  intakeEnabled: true,
  schedule: null,
  version: null,
};

test("isolates private schedule reads and sends separate write guards", async () => {
  const fetcher = vi.fn(async () => Response.json(empty));
  const api = createAdminClient(fetcher);
  const id = "a/b ?",
    path = "/api/v1/admin/entries/a%2Fb%20%3F/publication-schedule";
  expect(adminQueryKeys.publicationSchedule(id, "a")).not.toEqual(
    adminQueryKeys.publicationSchedule(id, "b"),
  );
  await expect(api.loadPublicationSchedule(id)).resolves.toEqual(empty);
  expect(fetcher).toHaveBeenCalledWith(
    path,
    expect.objectContaining({ credentials: "same-origin" }),
  );
  const put = {
    expectedRevision: 4,
    expectedVersion: null,
    requestedAt: empty.now,
    acknowledgeLatest: true as const,
  };
  await api.putPublicationSchedule(id, { ...put, idempotencyKey: "one" });
  await api.cancelPublicationSchedule(id, { expectedVersion: "opaque", idempotencyKey: "two" });
  for (const [method, key, body] of [
    ["PUT", "one", put],
    ["DELETE", "two", { expectedVersion: "opaque" }],
  ]) {
    expect(fetcher).toHaveBeenCalledWith(path, {
      method,
      credentials: "same-origin",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "idempotency-key": key,
      },
      body: JSON.stringify(body),
    });
  }
});
test("rejects malformed state and never echoes unvalidated failures", async () => {
  for (const data of [
    { ...empty, version: "invalid" },
    { ...empty, command: "secret" },
  ]) {
    const api = createAdminClient(async () => Response.json(data));
    await expect(api.loadPublicationSchedule("a")).rejects.toThrow("invalid response");
    await expect(
      api.cancelPublicationSchedule("a", { expectedVersion: "v", idempotencyKey: "k" }),
    ).rejects.toThrow("invalid response");
  }
  const api = createAdminClient(async () =>
    Response.json({ error: "private" }, { status: 403, headers: { "x-request-id": "safe-id" } }),
  );
  await expect(api.loadPublicationSchedule("a")).rejects.toMatchObject({
    status: 403,
    requestId: "safe-id",
    message: "The Lace API request failed (403).",
  });
});

test("validates private pages, separates views and forwards opaque cursors and cancellation", async () => {
  const page = {
    now: empty.now,
    intakeEnabled: false,
    items: [
      {
        entryId: "e",
        modelKey: "home",
        modelLabel: "Home",
        version: "v",
        title: "Title",
        schedule: {
          scheduleId: "s",
          scheduler: { id: "u", displayName: "Ada" },
          requestedAt: empty.now,
          state: "pending",
        },
      },
    ],
  };
  const fetcher = vi.fn(async () => Response.json(page));
  const api = createAdminClient(fetcher);
  const signal = new AbortController().signal;
  await expect(api.listPublicationSchedules("pending", "a+b&/", signal)).resolves.toEqual(page);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/v1/admin/publication-schedules?view=pending&after=a%2Bb%26%2F",
    expect.objectContaining({ signal, credentials: "same-origin" }),
  );
  await expect(api.listPublicationSchedules("results")).rejects.toThrow("invalid response");
  fetcher.mockResolvedValueOnce(Response.json({ ...page, items: [] }));
  await expect(api.listPublicationSchedules("results")).resolves.toMatchObject({ items: [] });
  fetcher.mockResolvedValueOnce(Response.json({ ...page, secret: true }));
  await expect(api.listPublicationSchedules("pending")).rejects.toThrow("invalid response");
  fetcher.mockResolvedValueOnce(
    Response.json({ private: "body" }, { status: 403, headers: { "x-request-id": "safe" } }),
  );
  await expect(api.listPublicationSchedules("pending")).rejects.toMatchObject({
    status: 403,
    requestId: "safe",
    message: "The Lace API request failed (403).",
  });
  const key = adminQueryKeys.publicationSchedules;
  expect(key("a", "pending")).not.toEqual(key("b", "pending"));
  expect(key("a", "pending")).not.toEqual(key("a", "results"));
});
