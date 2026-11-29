import {
  publicationGroupConfigSchema,
  publicationGroupReceiptSchema,
  publicationGroupPageSchema,
  type PublicationGroupRequestDto,
} from "@lacecms/contracts";
import { request, parse, type Fetcher } from "../admin-transport.js";

export function publicationClient(fetcher: Fetcher) {
  return {
    loadPublicationGroupConfig: async () =>
      parse(
        publicationGroupConfigSchema,
        await request(fetcher, "/api/v1/admin/publication-groups/config"),
      ),
    submitPublicationGroup: async (
      modelKey: string,
      input: PublicationGroupRequestDto,
      idempotencyKey: string,
    ) =>
      parse(
        publicationGroupReceiptSchema,
        await request(
          fetcher,
          `/api/v1/admin/collections/${encodeURIComponent(modelKey)}/publication-groups`,
          {
            method: "POST",
            headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
            body: JSON.stringify(input),
          },
        ),
      ),
    loadPublicationGroup: async (
      modelKey: string,
      groupId: string,
      after?: string,
      limit?: number,
    ) => {
      const search = new URLSearchParams();
      if (after !== undefined) search.set("after", after);
      if (limit !== undefined) search.set("limit", String(limit));
      const suffix = search.size === 0 ? "" : `?${search.toString()}`;
      return parse(
        publicationGroupPageSchema,
        await request(
          fetcher,
          `/api/v1/admin/collections/${encodeURIComponent(modelKey)}/publication-groups/${encodeURIComponent(groupId)}${suffix}`,
        ),
      );
    },
  };
}
