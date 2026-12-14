import {
  restoreTrashEntryResultSchema,
  trashGroupPageSchema,
  trashGroupReceiptSchema,
  trashListPageSchema,
  trashReviewSchema,
  type TrashGroupConfirmRequestDto,
  type TrashReviewRequestDto,
} from "@lacecms/contracts";
import type { AdminClient } from "../admin-client-types.js";
import {
  AdminClientError,
  parse,
  postJson,
  request,
  requestExchange,
  type Fetcher,
} from "../admin-transport.js";

export function trashClient(fetcher: Fetcher) {
  return {
    listTrash: async (query: NonNullable<Parameters<AdminClient["listTrash"]>[0]> = {}) => {
      const search = new URLSearchParams();
      if (query.q !== undefined) search.set("q", query.q);
      if (query.modelKey !== undefined) search.set("modelKey", query.modelKey);
      if (query.cursor !== undefined) search.set("cursor", query.cursor);
      if (query.limit !== undefined) search.set("limit", String(query.limit));
      return parse(
        trashListPageSchema,
        await request(
          fetcher,
          search.size === 0 ? "/api/v1/admin/trash" : `/api/v1/admin/trash?${search}`,
        ),
      );
    },
    restoreTrashEntry: async (entryId: string, expectedRevision: number) =>
      parse(
        restoreTrashEntryResultSchema,
        await postJson(fetcher, `/api/v1/admin/trash/${encodeURIComponent(entryId)}/restore`, {
          expectedRevision,
        }),
      ),
    purgeTrashEntry: async (entryId: string, expectedRevision: number, confirmation: string) => {
      const exchange = await requestExchange(
        fetcher,
        `/api/v1/admin/trash/${encodeURIComponent(entryId)}`,
        {
          body: JSON.stringify({ expectedRevision, confirmation }),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        },
      );
      if (exchange.status !== 204)
        throw new AdminClientError({ message: "The Lace API returned an invalid response." });
    },
    reviewTrashGroup: async (input: TrashReviewRequestDto) =>
      parse(trashReviewSchema, await postJson(fetcher, "/api/v1/admin/trash/reviews", input)),
    confirmTrashGroup: async (input: TrashGroupConfirmRequestDto, idempotencyKey: string) =>
      parse(
        trashGroupReceiptSchema,
        await request(fetcher, "/api/v1/admin/trash/groups", {
          method: "POST",
          headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
          body: JSON.stringify(input),
        }),
      ),
    recoverTrashGroup: async (idempotencyKey: string) =>
      parse(
        trashGroupReceiptSchema,
        await request(fetcher, "/api/v1/admin/trash/groups", {
          headers: { "idempotency-key": idempotencyKey },
        }),
      ),
    loadTrashGroup: async (groupId: string, cursor?: string, limit?: number) => {
      const search = new URLSearchParams();
      if (cursor !== undefined) search.set("cursor", cursor);
      if (limit !== undefined) search.set("limit", String(limit));
      const suffix = search.size === 0 ? "" : `?${search}`;
      return parse(
        trashGroupPageSchema,
        await request(
          fetcher,
          `/api/v1/admin/trash/groups/${encodeURIComponent(groupId)}${suffix}`,
        ),
      );
    },
  };
}
