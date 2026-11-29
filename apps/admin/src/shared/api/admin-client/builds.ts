import {
  buildSiteSelectionSchema,
  buildQueueReceiptSchema,
  siteBuildRecordSchema,
  siteBuildListSchema,
} from "@lacecms/contracts";
import { request, parse, type Fetcher } from "../admin-transport.js";

export function buildsClient(fetcher: Fetcher) {
  return {
    loadBuildSite: async () =>
      parse(buildSiteSelectionSchema, await request(fetcher, "/api/v1/admin/build-site")),
    listBuilds: async (after?: string, limit?: number) => {
      const search = new URLSearchParams();
      if (after !== undefined) search.set("after", after);
      if (limit !== undefined) search.set("limit", String(limit));
      const suffix = search.size === 0 ? "" : `?${search.toString()}`;
      return parse(
        siteBuildListSchema,
        await request(fetcher, `/api/v1/admin/site-builds${suffix}`),
      );
    },
    getBuild: async (buildId: string) =>
      parse(
        siteBuildRecordSchema,
        await request(fetcher, `/api/v1/admin/site-builds/${encodeURIComponent(buildId)}`),
      ),
    requestBuild: async () =>
      parse(
        buildQueueReceiptSchema,
        await request(fetcher, "/api/v1/admin/builds", { method: "POST" }),
      ),
    retryBuild: async (buildId: string) =>
      parse(
        buildQueueReceiptSchema,
        await request(fetcher, `/api/v1/admin/builds/${encodeURIComponent(buildId)}/retry`, {
          method: "POST",
        }),
      ),
  };
}
