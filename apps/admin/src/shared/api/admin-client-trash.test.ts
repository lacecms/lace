import { expect, test, vi } from "vitest";
import { AdminClientError, createAdminClient } from "./admin-client.js";

test("the move receipt exposes only the revision issued with HTTP 204", async () => {
  const fetcher = vi.fn<typeof fetch>();
  const client = createAdminClient(fetcher);
  fetcher.mockResolvedValueOnce(
    new Response(null, { status: 204, headers: { "Trash-Revision": "17" } }),
  );
  await expect(client.deleteEntry("entry/1", 16)).resolves.toBe(17);
  expect(fetcher).toHaveBeenLastCalledWith("/api/v1/admin/entries/entry%2F1", {
    body: '{"expectedRevision":16}',
    credentials: "same-origin",
    headers: { accept: "application/json", "content-type": "application/json" },
    method: "DELETE",
  });

  for (const header of [null, '"17"', "17, 18", "0", "9007199254740992"]) {
    fetcher.mockResolvedValueOnce(
      new Response(null, {
        status: 204,
        headers: header === null ? {} : { "Trash-Revision": header },
      }),
    );
    await expect(client.deleteEntry("entry/1", 16)).rejects.toBeInstanceOf(AdminClientError);
  }
});

test("Trash listing preserves opaque cursors and purge sends the exact confirmation in JSON", async () => {
  const page = { items: [], total: 3, cleanup: "paused", now: "2026-12-13T10:00:00.000Z" };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const client = createAdminClient(fetcher);
  await expect(
    client.listTrash({ q: "%_", cursor: "x+/=", modelKey: "notes", limit: 1 }),
  ).resolves.toEqual(page);
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    "/api/v1/admin/trash?q=%25_&modelKey=notes&cursor=x%2B%2F%3D&limit=1",
  );
  await expect(client.purgeTrashEntry("entry/1", 2, "Saved title")).resolves.toBeUndefined();
  expect(fetcher).toHaveBeenLastCalledWith("/api/v1/admin/trash/entry%2F1", {
    body: '{"expectedRevision":2,"confirmation":"Saved title"}',
    credentials: "same-origin",
    headers: { accept: "application/json", "content-type": "application/json" },
    method: "DELETE",
  });
});

test("group confirmation and recovery use the same request key header", async () => {
  const reviewed = {
    reviewId: "review",
    action: "empty",
    total: 3,
    expiresAt: "2026-12-13T10:15:00.000Z",
  };
  const admitted = { groupId: "group/one" };
  const page = {
    ...admitted,
    action: "empty",
    total: 3,
    completed: 3,
    counts: { pending: 0, moved: 0, restored: 0, purged: 3, skipped: 0, failed: 0 },
    items: [],
    build: null,
    closedAt: "2026-12-13T10:01:00.000Z",
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(reviewed))
    .mockResolvedValueOnce(Response.json(admitted, { status: 202 }))
    .mockResolvedValueOnce(Response.json(admitted))
    .mockResolvedValueOnce(Response.json(page));
  const client = createAdminClient(fetcher);
  const confirmation = {
    reviewId: reviewed.reviewId,
    confirmed: true,
    confirmation: "DELETE",
  } as const;
  await expect(client.reviewTrashGroup({ action: "empty" })).resolves.toEqual(reviewed);
  await expect(client.confirmTrashGroup(confirmation, "my-key")).resolves.toEqual(admitted);
  await expect(client.recoverTrashGroup("my-key")).resolves.toEqual(admitted);
  await expect(client.loadTrashGroup(admitted.groupId, "cursor+/", 5)).resolves.toEqual(page);
  expect(fetcher.mock.calls).toEqual([
    [
      "/api/v1/admin/trash/reviews",
      {
        body: '{"action":"empty"}',
        method: "POST",
        credentials: "same-origin",
        headers: { accept: "application/json", "content-type": "application/json" },
      },
    ],
    [
      "/api/v1/admin/trash/groups",
      {
        body: JSON.stringify(confirmation),
        method: "POST",
        credentials: "same-origin",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "idempotency-key": "my-key",
        },
      },
    ],
    [
      "/api/v1/admin/trash/groups",
      {
        credentials: "same-origin",
        headers: { accept: "application/json", "idempotency-key": "my-key" },
      },
    ],
    [
      "/api/v1/admin/trash/groups/group%2Fone?cursor=cursor%2B%2F&limit=5",
      {
        credentials: "same-origin",
        headers: { accept: "application/json" },
      },
    ],
  ]);
});
