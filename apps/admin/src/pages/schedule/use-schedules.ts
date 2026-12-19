import type { PublicationSchedulePageDto } from "@lacecms/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSession, useSessionRecovery } from "../../entities/session/index.js";
import { AdminClientError, adminQueryKeys, useAdminClient } from "../../shared/api/index.js";

export class ChangedBoundary extends Error {}

function mergeRows(
  previous: PublicationSchedulePageDto | undefined,
  page: PublicationSchedulePageDto,
) {
  const rows = new Map(previous?.items.map((item) => [item.entryId, item]));
  for (const item of page.items) {
    const existing = rows.get(item.entryId);
    if (existing && existing.version !== item.version) throw new ChangedBoundary();
    rows.set(item.entryId, item);
  }
  return [...rows.values()];
}

export function useSchedules(view: "pending" | "results") {
  const client = useAdminClient();
  const { id } = useSession();
  // Only an explicit Load more may append. Every automatic fetch starts at the head.
  const continuation = useRef<PublicationSchedulePageDto | undefined>(undefined);
  const query = useQuery({
    queryKey: adminQueryKeys.publicationSchedules(id, view),
    gcTime: 0,
    retry: false,
    networkMode: "always",
    refetchOnWindowFocus: false,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const previous = continuation.current;
      continuation.current = undefined;
      try {
        const page = await client.listPublicationSchedules(view, previous?.nextCursor, signal);
        return { ...page, items: mergeRows(previous, page), receivedAt: performance.now() };
      } catch (error) {
        // Replace the cached rows on denial. A later network error must not revive them.
        if (error instanceof AdminClientError && error.status === 403) return null;
        throw error;
      }
    },
  });
  useSessionRecovery(query.error);
  const { refetch } = query;
  useEffect(() => {
    let queued: number | undefined;
    function refresh() {
      if (document.hidden) return;
      window.clearTimeout(queued);
      queued = window.setTimeout(() => void refetch(), 0);
    }
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(queued);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refetch]);
  function loadMore() {
    if (query.isFetching || !query.data?.nextCursor) return;
    continuation.current = query.data;
    void refetch();
  }
  return { query, loadMore };
}
