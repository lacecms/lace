import {
  contentEntrySortSchema,
  collectionFieldFilterSchema,
  canonicalCollectionFilters,
  MAX_COLLECTION_FILTER_BYTES,
  type CollectionFieldFilterDto,
  contentEntryStatusSchema,
  MAX_ENTRY_SEARCH_LENGTH,
  type ContentEntrySortDto,
  type ContentEntryStatusDto,
} from "@lacecms/contracts";
import * as v from "valibot";

/**
 * The collection-list search, status filter, and sort carried in the route URL.
 * Every key is present so an unsupported raw value inherited from the root
 * route's unvalidated search is overridden rather than passed through.
 */
export interface CollectionSearch {
  readonly group: string | undefined;
  readonly filters: readonly CollectionFieldFilterDto[] | undefined;
  readonly q: string | undefined;
  readonly sort: ContentEntrySortDto | undefined;
  readonly status: ContentEntryStatusDto | undefined;
}

/**
 * Keeps only the list parameters the API accepts. Unsupported values are
 * dropped instead of failing the route. The model's own default sort is
 * dropped once metadata is known (`resolveCollectionListSearch`).
 */
export function parseCollectionSearch(search: Record<string, unknown>): CollectionSearch {
  const q = typeof search.q === "string" ? search.q.trim() : "";
  const status = v.safeParse(contentEntryStatusSchema, search.status);
  const sort = v.safeParse(contentEntrySortSchema, search.sort);
  let raw: unknown = search.filters;
  if (typeof raw === "string") {
    try {
      raw =
        new TextEncoder().encode(raw).byteLength <= MAX_COLLECTION_FILTER_BYTES
          ? JSON.parse(raw)
          : undefined;
    } catch {
      raw = undefined;
    }
  }
  const seen = new Set<string>();
  const filters: CollectionFieldFilterDto[] = [];
  if (
    Array.isArray(raw) &&
    raw.length <= 16 &&
    new TextEncoder().encode(JSON.stringify(raw)).byteLength <= MAX_COLLECTION_FILTER_BYTES
  ) {
    for (const candidate of raw) {
      const parsed = v.safeParse(collectionFieldFilterSchema, candidate);
      if (parsed.success && !seen.has(parsed.output.field)) {
        filters.push(parsed.output);
        seen.add(parsed.output.field);
      }
    }
  }
  return {
    group:
      typeof search.group === "string" && search.group.length > 0 && search.group.length <= 255
        ? search.group
        : undefined,
    filters: filters.length ? canonicalCollectionFilters(filters) : undefined,
    q: q.length > 0 && q.length <= MAX_ENTRY_SEARCH_LENGTH ? q : undefined,
    sort: sort.success ? sort.output : undefined,
    status: status.success ? status.output : undefined,
  };
}
