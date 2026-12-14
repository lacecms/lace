import { modelKindsMatchingDelivery } from "../shared/model-kind-sql.js";
import { activeEntrySql } from "../shared/entry-membership.js";
import { failure } from "../shared/failures.js";
import type {
  PublicContentEntry,
  PublicGlobalContent,
  PublicRecordContent,
} from "@lacecms/application";
import type { ContentEntry, MediaMetadata } from "@lacecms/domain";
import type { EntryRow } from "../content/entries.js";
import { MEDIA_COLUMNS_SQL, mediaMetadata } from "../media/catalog.js";

export interface PublicRow extends EntryRow {
  readonly internal_links_json: string;
  readonly path: string;
  readonly published_created_at: number;
}

export interface PublicGlobalRow extends EntryRow {
  readonly internal_links_json: string;
  readonly published_created_at: number;
}

/** Local delivered projection, ordered by exact source location and scoped by snapshot PK. */
export const PUBLIC_INTERNAL_LINKS_JSON_SQL = `(select coalesce(json_group_array(json_object(
  'sourceKey', source_key, 'area', area, 'pointer', field_path, 'targetId', target_entry_id)), '[]')
  from (select source_key,area,field_path,target_entry_id from content_entry_link_references
    where snapshot_id=s.id and purpose='url' and delivered=1 order by source_key,area,field_path))`;

export const PUBLIC_ROUTE_FROM_SQL = `from published_routes r
   join content_entries e on e.id = r.entry_id and e.published_snapshot_id = r.snapshot_id and ${activeEntrySql("e")}
   join content_snapshots s on s.id = r.snapshot_id`;

export const PUBLIC_ROUTE_SQL = `select e.id, e.model_key, e.draft_snapshot_id, e.published_snapshot_id,
        r.path, s.created_at as published_created_at, ${PUBLIC_INTERNAL_LINKS_JSON_SQL} as internal_links_json
   ${PUBLIC_ROUTE_FROM_SQL}`;

/**
 * Whether published collection entry `e` has no published route: the stored
 * invariant that identifies an entry of a route-less collection, because a
 * routed entry's route is written atomically with its publication.
 */
export const ROUTE_LESS_PUBLISHED_SQL = `not exists (select 1 from published_routes rr
                  where rr.entry_id = e.id and rr.snapshot_id = e.published_snapshot_id)`;

const PUBLIC_RECORD_MODEL_KINDS_SQL = modelKindsMatchingDelivery(
  ({ publicFamily }) => publicFamily === "records",
);
const PUBLIC_GLOBAL_MODEL_KINDS_SQL = modelKindsMatchingDelivery(
  ({ publicFamily }) => publicFamily === "globals",
);

function publicRecordFromSql(kinds: string): string {
  return `from content_models m
   cross join content_entries e on e.model_key = m.key and ${activeEntrySql("e")}
   join content_snapshots s on s.id = e.published_snapshot_id
  where m.kind in ${kinds} and ${ROUTE_LESS_PUBLISHED_SQL}`;
}
export const PUBLIC_RECORD_FROM_SQL = publicRecordFromSql(PUBLIC_RECORD_MODEL_KINDS_SQL);

/** Published entries of route-less collections; reads no route. */
export function publicRecordSql(kinds: string): string {
  return `select e.id, e.model_key, e.draft_snapshot_id, e.published_snapshot_id,
        s.created_at as published_created_at, ${PUBLIC_INTERNAL_LINKS_JSON_SQL} as internal_links_json
   ${publicRecordFromSql(kinds)}`;
}
export const PUBLIC_RECORD_SQL = publicRecordSql(PUBLIC_RECORD_MODEL_KINDS_SQL);

export const PUBLIC_GLOBAL_FROM_SQL = `from content_entries e
   join content_models m on m.key = e.model_key and m.kind in ${PUBLIC_GLOBAL_MODEL_KINDS_SQL} and ${activeEntrySql("e")}
   join content_snapshots s on s.id = e.published_snapshot_id`;

/** Published route-less globals; never joins `published_routes`. */
export const PUBLIC_GLOBAL_SQL = `select e.id, e.model_key, e.draft_snapshot_id, e.published_snapshot_id,
        s.created_at as published_created_at, ${PUBLIC_INTERNAL_LINKS_JSON_SQL} as internal_links_json
   ${PUBLIC_GLOBAL_FROM_SQL}`;

/**
 * Excludes a reference `r` held by a hidden block, which is never delivered;
 * `$fields` and `$seo` never match a block key.
 */
export const DELIVERED_REFERENCE_SQL = `not exists (select 1 from content_blocks b
                    where b.snapshot_id = r.snapshot_id and b.block_key = r.source_key
                      and b.hidden = 1)`;

export const PUBLIC_MEDIA_SQL = `select ${MEDIA_COLUMNS_SQL}
   from media m
  where m.id = ? and exists (
    select 1 from content_media_references r
    join content_entries e on e.published_snapshot_id = r.snapshot_id and ${activeEntrySql("e")}
    where r.media_id = m.id and ${DELIVERED_REFERENCE_SQL}
  ) limit 1`;

/** Active media delivered by the given published snapshots, one row per pair. */
export function publicSnapshotMediaSql(count: number): string {
  return publicSnapshotMediaBySelectionSql(Array.from({ length: count }, () => "?").join(", "));
}

/** Accepts a trusted published snapshot selector or positional placeholders. */
export function publicSnapshotMediaBySelectionSql(snapshotIds: string): string {
  return `select distinct r.snapshot_id as public_snapshot_id, ${MEDIA_COLUMNS_SQL}
   from content_media_references r
   join media m on m.id = r.media_id
  where r.snapshot_id in (${snapshotIds})
    and m.status = 'active' and ${DELIVERED_REFERENCE_SQL}
  order by r.snapshot_id asc, m.id asc`;
}

/** Groups `publicSnapshotMediaSql` rows by published snapshot ID. */
export function publicSnapshotMedia(
  rows: readonly Record<string, unknown>[],
): Map<string, readonly MediaMetadata[]> {
  const result = new Map<string, MediaMetadata[]>();
  for (const row of rows) {
    const snapshotId = row.public_snapshot_id;
    if (typeof snapshotId !== "string") failure("Public media snapshot ID is invalid.");
    const items = result.get(snapshotId) ?? [];
    items.push(mediaMetadata(row));
    result.set(snapshotId, items);
  }
  return result;
}

/** Projects a published route row into a public entry with its referenced media. */
export function publicContentEntry(
  row: PublicRow,
  entries: ReadonlyMap<string, ContentEntry>,
  media: ReadonlyMap<string, readonly MediaMetadata[]>,
): PublicContentEntry {
  const entry = entries.get(row.id);
  if (entry === undefined) failure("Published route references an unreadable entry.");
  return Object.freeze({
    entry: publicEntry(entry),
    internalLinks: Object.freeze(JSON.parse(row.internal_links_json)),
    media: Object.freeze([...(media.get(row.published_snapshot_id ?? "") ?? [])]),
    path: row.path,
  });
}

/** Projects a published global row into a public global with its referenced media. */
export function publicGlobalContent(
  row: PublicGlobalRow,
  entries: ReadonlyMap<string, ContentEntry>,
  media: ReadonlyMap<string, readonly MediaMetadata[]>,
): PublicGlobalContent {
  const entry = entries.get(row.id);
  if (entry === undefined) failure("Published global references an unreadable entry.");
  return Object.freeze({
    entry: publicEntry(entry),
    internalLinks: Object.freeze(JSON.parse(row.internal_links_json)),
    media: Object.freeze([...(media.get(row.published_snapshot_id ?? "") ?? [])]),
  });
}

/** Projects a published route-less collection row into a public record with its media. */
export function publicRecordContent(
  row: PublicGlobalRow,
  entries: ReadonlyMap<string, ContentEntry>,
  media: ReadonlyMap<string, readonly MediaMetadata[]>,
): PublicRecordContent {
  const entry = entries.get(row.id);
  if (entry === undefined) failure("Published record references an unreadable entry.");
  return Object.freeze({
    entry: publicEntry(entry),
    internalLinks: Object.freeze(JSON.parse(row.internal_links_json)),
    media: Object.freeze([...(media.get(row.published_snapshot_id ?? "") ?? [])]),
  });
}

/**
 * Public projections cannot disclose the independently mutable draft snapshot
 * or hidden blocks, which stay stored but are never delivered.
 */
export function publicEntry(entry: ContentEntry): ContentEntry {
  if (entry.published === undefined) failure("Public entry is missing its published snapshot.");
  const published = Object.freeze({
    ...entry.published,
    blocks: Object.freeze(entry.published.blocks.filter((block) => !block.hidden)),
  });
  return Object.freeze({
    draft: Object.freeze({ ...published, state: "draft" as const }),
    id: entry.id,
    model: entry.model,
    published,
  });
}
