import {
  actorDisplayName,
  ALLOWED_MEDIA_MIME_TYPES,
  assertBuildExportPageSize,
  foldAscii,
  MAX_MEDIA_USAGE_ENTRIES,
} from "@lacecms/application";
import type {
  ActorSummary,
  BuildContentExportPage,
  ContentLinkReadPort,
  ContentReferenceReadPort,
  ReferenceTargetQuery,
  ReferenceImpactQuery,
  CursorPage,
  CursorPageInput,
  ExportBuildContentPageInput,
  LinkImpactQuery,
  LinkTargetQuery,
  ListMediaInput,
  ListMediaTagsInput,
  ListPublicContentInput,
  LoadContentEntryInput,
  LoadMediaUsageInput,
  MediaCatalogItem,
  MediaTagCount,
  MediaUploadOwnership,
  MediaUsageEntry,
  PublicContentEntry,
  PublicGlobalContent,
  PublicRecordContent,
  SiteBuildRecord,
  TrashListQuery,
} from "@lacecms/application";
import type { ListQueryLimits } from "@lacecms/content";
import { PreviewContextLimitError } from "@lacecms/domain";
import type {
  ActorId,
  ContentEntry,
  ContentModelKey,
  DraftSnapshot,
  MediaId,
  MediaMetadata,
  PublishedSnapshot,
  SiteBuildId,
} from "@lacecms/domain";
import {
  assertBuildExportVersion,
  BUILD_EXPORT_CANDIDATES_SQL,
  BUILD_EXPORT_FIRST_PAGE_VERSION_SQL,
  BUILD_EXPORT_RECORD_CANDIDATES_SQL,
  BUILD_EXPORT_VERSION_SQL,
  buildExportPage,
  buildExportPageRange,
  buildExportPageSql,
  decodeBuildExportCursor,
} from "../builds/export.js";
import type {
  BuildExportCandidateRow,
  BuildExportPageRange,
  BuildExportRecordCandidateRow,
} from "../builds/export.js";
import { siteBuildRecord } from "../builds/site-builds.js";
import type { SiteBuildRow } from "../builds/site-builds.js";
import { BLOCK_COLUMNS_SQL } from "../content/blocks.js";
import type { BlockRow } from "../content/blocks.js";
import { ACTIVE_ENTRY_BY_ID_SQL } from "../content/entries.js";
import type { ContentModelResolver, EntryRow } from "../content/entries.js";
import {
  hydrateEntries,
  SNAPSHOT_COLUMNS_SQL,
  snapshotValue,
  storedSnapshots,
} from "../content/snapshots.js";
import { SNAPSHOT_FIELDS_SQL, SNAPSHOT_FROM_SQL } from "../content/snapshot-columns.js";
import type { SnapshotRow } from "../content/snapshots.js";
import { trashListPlan, type TrashListRow } from "../content/trash-list.js";
import { activeEntrySql } from "../shared/entry-membership.js";
import { PUBLIC_MEDIA_SQL, publicGlobalContent, publicRecordContent } from "../delivery/public.js";
import type { PublicGlobalRow, PublicRow } from "../delivery/public.js";
import { assemblePublicPage, routedPublicContent } from "../delivery/public-page.js";
import type { PublicProjector } from "../delivery/public-page.js";
import {
  publicGlobalSelection,
  publicListSelection,
  publicPathSelection,
  publicReadStatements,
} from "../delivery/public-selection.js";
import type { PublicSelection } from "../delivery/public-selection.js";
import { SqlContentLinkReader } from "../links/reader.js";
import type { LinkReadSql } from "../links/reader.js";
import {
  decodeMediaCursor,
  MEDIA_BY_ID_SQL,
  MEDIA_CATALOG_SQL,
  MEDIA_SORT_SQL,
  mediaCatalogItem,
  mediaCursorKind,
  mediaMetadata,
} from "../media/catalog.js";
import { mediaListFilters, mediaTagCatalogQuery } from "../media/tags.js";
import {
  admittedDrafts,
  detachAdmissionSql,
  type DetachAdmissionRow,
} from "../content/media-detachment.js";
import { MEDIA_USAGE_SQL, mediaUsageEntries } from "../media/usage.js";
import type { MediaUsageRow } from "../media/usage.js";
import {
  encodeCursor,
  encodeSortCursor,
  operationalCursor,
  operationalPage,
} from "../shared/cursors.js";
import { failure } from "../shared/failures.js";
import { assertPageSize, chunks } from "../shared/values.js";

/** One read statement with its positional parameters. */
export interface SqlReadStatement {
  readonly sql: string;
  readonly params: readonly unknown[];
}

/** Rows of each statement of one read group, in statement order. */
export type SqlReadGroupRows = readonly (readonly unknown[])[];

/** Native read capability a runtime supplies to `SqlContentReader`. */
export interface ContentReadSql extends LinkReadSql {
  /** Largest identifier group bound into one `in (...)` list. */
  readonly bindChunk: number;
  /**
   * Runs the first group and any follow-up statements derived from its rows.
   * Node uses one read transaction. D1 uses one atomic batch per nonempty
   * group, so callers that need a second group must check the version.
   */
  readGroups(
    first: readonly SqlReadStatement[],
    next: (rows: SqlReadGroupRows) => readonly SqlReadStatement[],
  ): Promise<readonly [SqlReadGroupRows, SqlReadGroupRows]>;
}

/**
 * Bounded content, media, delivery and build reads shared by the Node and D1
 * repositories; adapters supply only their native execution capability.
 */
export class SqlContentReader implements ContentLinkReadPort, ContentReferenceReadPort {
  private readonly links: SqlContentLinkReader;

  public constructor(
    private readonly sql: ContentReadSql,
    private readonly resolveModel: ContentModelResolver,
  ) {
    this.links = new SqlContentLinkReader(sql);
  }

  public readReferenceImpact(query: ReferenceImpactQuery & { readonly actorId: string }) {
    return this.links.readReferenceImpact(query);
  }
  public resolveReferenceTargets(ids: readonly string[], includeTrash?: boolean) {
    return this.links.resolveReferenceTargets(ids, includeTrash);
  }
  public listReferenceTargets(query: ReferenceTargetQuery) {
    return this.links.listReferenceTargets(query);
  }
  public resolveLinkTargets(ids: readonly string[]) {
    return this.links.resolveLinkTargets(ids);
  }
  public listLinkTargets(input: LinkTargetQuery) {
    return this.links.listLinkTargets(input);
  }
  public readLinkImpact(input: LinkImpactQuery & { readonly actorId: string }) {
    return this.links.readLinkImpact(input);
  }

  public async load(input: LoadContentEntryInput): Promise<ContentEntry | null> {
    return this.loadEntry(input.entryId);
  }

  public async loadDraftForEdit({ entryId }: LoadContentEntryInput) {
    const [[snapshotRows, blockRows]] = await this.sql.readGroups(
      [
        {
          sql: `select e.model_key, ${SNAPSHOT_FIELDS_SQL} ${SNAPSHOT_FROM_SQL}
        join content_entries e on e.draft_snapshot_id=s.id where e.id=? and ${activeEntrySql("e")}`,
          params: [entryId],
        },
        {
          sql: `${BLOCK_COLUMNS_SQL} where snapshot_id=(select draft_snapshot_id from content_entries where id=? and ${activeEntrySql()}) order by position`,
          params: [entryId],
        },
      ],
      () => [],
    );
    const row = snapshotRows?.[0] as (SnapshotRow & { model_key: string }) | undefined;
    if (!row) return null;
    const model = this.resolveModel(row.model_key);
    if (!model) failure("Content model is unavailable in runtime configuration.");
    const stored = storedSnapshots([row], blockRows as readonly BlockRow[]).get(row.id)!;
    return { id: entryId, model, draft: snapshotValue(stored, "draft") };
  }

  public async loadDraft(input: LoadContentEntryInput): Promise<DraftSnapshot | null> {
    return (await this.loadEntry(input.entryId))?.draft ?? null;
  }

  public async loadPublished(input: LoadContentEntryInput): Promise<PublishedSnapshot | null> {
    return (await this.loadEntry(input.entryId))?.published ?? null;
  }

  public async describeActors(ids: readonly ActorId[]): Promise<readonly ActorSummary[]> {
    const names = new Map<string, string>();
    for (const group of chunks([...new Set(ids)], this.sql.bindChunk)) {
      const rows = await this.sql.all<{ readonly actor_id: string; readonly display_name: string }>(
        `select actor_id, display_name from content_actor_profiles where actor_id in (${group.map(() => "?").join(", ")})`,
        ...group,
      );
      for (const row of rows) names.set(row.actor_id, row.display_name);
    }
    return Object.freeze(
      ids.map((id) => Object.freeze({ displayName: actorDisplayName(id, names.get(id)), id })),
    );
  }

  public async listTrash(query: TrashListQuery, limits: ListQueryLimits) {
    const plan = await trashListPlan(query, limits);
    const [[items, totals]] = await this.sql.readGroups([plan.items, plan.total], () => []);
    const [{ total }] = totals as readonly [{ readonly total: number }];
    return plan.page(items as readonly TrashListRow[], total);
  }

  public async listPublic(input: ListPublicContentInput): Promise<CursorPage<PublicContentEntry>> {
    return this.readPublic(publicListSelection(input, "public"), routedPublicContent);
  }

  public async listPublicRecords(
    input: ListPublicContentInput,
  ): Promise<CursorPage<PublicRecordContent>> {
    return this.readPublic(publicListSelection(input, "public-records"), publicRecordContent);
  }

  public async publishedContentVersion(): Promise<number> {
    const row = await this.first<{ readonly version: number }>(
      "select version from published_state where singleton_key = 1",
    );
    return row?.version ?? 0;
  }

  public async loadPublic(path: string): Promise<PublicContentEntry | null> {
    const page = await this.readPublic(publicPathSelection(path), routedPublicContent);
    return page.items[0] ?? null;
  }

  public async loadPublicGlobal(modelKey: ContentModelKey): Promise<PublicGlobalContent | null> {
    const page = await this.readPublic(publicGlobalSelection(modelKey), publicGlobalContent);
    return page.items[0] ?? null;
  }

  public async loadPublicMedia(id: string): Promise<MediaMetadata | null> {
    const row = await this.first<Record<string, unknown>>(PUBLIC_MEDIA_SQL, id);
    return row === undefined ? null : mediaMetadata(row);
  }

  public async loadMediaMany(ids: readonly string[]): Promise<readonly MediaMetadata[]> {
    const result: MediaMetadata[] = [];
    for (const group of chunks([...new Set(ids)], this.sql.bindChunk)) {
      const sql = `select * from media where id in (${group.map(() => "?").join(", ")})`;
      const rows = await this.sql.all<Record<string, unknown>>(sql, ...group);
      result.push(...rows.map(mediaMetadata));
    }
    return result;
  }

  public async loadMedia(id: string): Promise<MediaMetadata | null> {
    const row = await this.first<Record<string, unknown>>(MEDIA_BY_ID_SQL, id);
    return row === undefined ? null : mediaMetadata(row);
  }

  public async checkMediaUploadOwnership(
    id: MediaId,
    storageKey: string,
  ): Promise<MediaUploadOwnership> {
    const rows = await this.sql.all<{ id: string; storage_key: string }>(
      "select id, storage_key from media where id = ? or storage_key = ? limit 2",
      id,
      storageKey,
    );
    const [row] = rows;
    if (row === undefined) return "absent";
    if (rows.length === 1 && row.id === id && row.storage_key === storageKey) return "matching";
    return "conflicting";
  }

  public async loadDeletingMedia(id: string): Promise<MediaMetadata | null> {
    const media = await this.loadMedia(id);
    return media?.status === "deleting" ? media : null;
  }

  public async listMedia(input: ListMediaInput): Promise<CursorPage<MediaCatalogItem>> {
    const limit = assertPageSize(input.limit);
    const descending = input.sort.startsWith("-");
    const sort = MEDIA_SORT_SQL[descending ? input.sort.slice(1) : input.sort];
    if (sort === undefined) failure("Media sort is unsupported.");
    if (input.type !== undefined && !ALLOWED_MEDIA_MIME_TYPES.includes(input.type)) {
      failure("Media type filter is unsupported.");
    }
    const kind = mediaCursorKind(input);
    const after =
      input.after === undefined ? undefined : decodeMediaCursor(input.after, kind, input.sort);
    const comparison = descending ? "<" : ">";
    const direction = descending ? "desc" : "asc";
    const tagFilter = mediaListFilters(input);
    const conditions: string[] = [...tagFilter.conditions];
    const bindings: (number | string)[] = [...tagFilter.bindings];
    if (input.q !== undefined) {
      conditions.push("instr(lower(m.filename), ?) > 0");
      bindings.push(foldAscii(input.q));
    }
    if (input.type !== undefined) {
      conditions.push("m.mime_type = ?");
      bindings.push(input.type);
    }
    if (after !== undefined) {
      conditions.push(
        `(${sort.order} ${comparison} ? or (${sort.order} = ? and m.id ${comparison} ?))`,
      );
      bindings.push(after.value, after.value, after.id);
    }
    const rows = await this.sql.all<Record<string, unknown>>(
      `${MEDIA_CATALOG_SQL}, ${sort.value} as sort_value
         from media m
         left join content_actor_profiles profile on profile.actor_id = m.created_by
        ${conditions.length === 0 ? "" : `where ${conditions.join(" and ")}`}
        order by ${sort.order} ${direction}, m.id ${direction} limit ?`,
      ...bindings,
      limit + 1,
    );
    const pageRows = rows.slice(0, limit);
    const last = pageRows.at(-1);
    return Object.freeze({
      items: Object.freeze(pageRows.map((row) => mediaCatalogItem(row))),
      ...(rows.length > limit && last !== undefined
        ? {
            nextCursor: encodeSortCursor(kind, last.sort_value as number | string, String(last.id)),
          }
        : {}),
    });
  }

  public async listMediaTags(input: ListMediaTagsInput): Promise<CursorPage<MediaTagCount>> {
    const query = mediaTagCatalogQuery(input);
    const rows = await this.sql.all<{ tag: string; count: number }>(query.sql, ...query.params);
    const items = rows
      .slice(0, input.limit)
      .map((row) => ({ tag: row.tag, count: Number(row.count) }));
    const last = items.at(-1);
    return {
      items,
      ...(rows.length > input.limit && last !== undefined
        ? { nextCursor: encodeSortCursor(query.kind, last.tag, last.tag) }
        : {}),
    };
  }

  public async loadMediaCatalogItem(id: string): Promise<MediaCatalogItem | null> {
    const row = await this.first<Record<string, unknown>>(
      `${MEDIA_CATALOG_SQL}
         from media m
         left join content_actor_profiles profile on profile.actor_id = m.created_by
        where m.id = ? limit 1`,
      id,
    );
    return row === undefined ? null : mediaCatalogItem(row);
  }

  public async loadDetachDrafts(id: string) {
    return admittedDrafts(await this.sql.all<DetachAdmissionRow>(detachAdmissionSql, id, id));
  }

  public async loadMediaUsage(input: LoadMediaUsageInput): Promise<readonly MediaUsageEntry[]> {
    if (
      !Number.isSafeInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > MAX_MEDIA_USAGE_ENTRIES
    ) {
      failure(`Media usage limit must be between 1 and ${MAX_MEDIA_USAGE_ENTRIES}.`);
    }
    return mediaUsageEntries(
      await this.sql.all<MediaUsageRow>(
        MEDIA_USAGE_SQL,
        input.mediaId,
        input.includeTrash === true ? 1 : 0,
        input.limit,
        input.mediaId,
      ),
    );
  }

  /**
   * Reads one page as two dependent read groups with at most ten statements:
   * the version and the entry and record candidate sizes, then the version
   * again with the page's range-bounded rows. The runtime runs both groups as one consistent read,
   * and each version increment is atomic with every published-state change,
   * so equal versions prove one published state.
   */
  public async exportBuildContentPage(
    input: ExportBuildContentPageInput,
    maxGlobalsBytes?: number,
  ): Promise<BuildContentExportPage> {
    const limit = assertBuildExportPageSize(input.limit);
    const after = input.after === undefined ? undefined : decodeBuildExportCursor(input.after);
    const first = after === undefined;
    const from = after?.path ?? "";
    const fromRecord = after?.record ?? (["", ""] as const);
    const sql = buildExportPageSql(first);
    let expected = 0;
    let range: BuildExportPageRange | undefined;
    const [, [versionRows, routes, records, snapshots, blocks, media, globals]] =
      await this.sql.readGroups(
        [
          {
            sql: first ? BUILD_EXPORT_FIRST_PAGE_VERSION_SQL : BUILD_EXPORT_VERSION_SQL,
            params: [],
          },
          { sql: BUILD_EXPORT_CANDIDATES_SQL, params: [from, limit + 1] },
          { sql: BUILD_EXPORT_RECORD_CANDIDATES_SQL, params: [...fromRecord, limit + 1] },
        ],
        ([stateRows, candidateRows, recordCandidateRows]) => {
          const state = stateRows![0] as {
            readonly globals_bytes?: number;
            readonly version: number;
          };
          expected = after?.version ?? state.version;
          assertBuildExportVersion(expected, state.version);
          if (maxGlobalsBytes !== undefined && (state.globals_bytes ?? 0) > maxGlobalsBytes)
            throw new PreviewContextLimitError();
          const pageRange = buildExportPageRange(
            from,
            candidateRows as readonly BuildExportCandidateRow[],
            limit,
            state.globals_bytes ?? 0,
            fromRecord,
            recordCandidateRows as readonly BuildExportRecordCandidateRow[],
          );
          range = pageRange;
          const recordRange = [...pageRange.afterRecord, ...pageRange.lastRecord];
          const ranged = (statement: string): SqlReadStatement => ({
            sql: statement,
            params: [pageRange.after, pageRange.last, ...recordRange],
          });
          return [
            { sql: BUILD_EXPORT_VERSION_SQL, params: [] },
            { sql: sql.routes, params: [pageRange.after, pageRange.last] },
            { sql: sql.records, params: recordRange },
            ranged(sql.snapshots),
            ranged(sql.blocks),
            ranged(sql.media),
            ...(sql.globals === undefined ? [] : [{ sql: sql.globals, params: [] }]),
          ];
        },
      );
    assertBuildExportVersion(expected, (versionRows![0] as { readonly version: number }).version);
    return buildExportPage(
      {
        blocks: blocks as readonly BlockRow[],
        ...(globals === undefined ? {} : { globals: globals as readonly PublicGlobalRow[] }),
        media: media as readonly Record<string, unknown>[],
        records: records as readonly PublicGlobalRow[],
        routes: routes as readonly PublicRow[],
        snapshots: snapshots as readonly SnapshotRow[],
      },
      range!,
      expected,
      this.resolveModel,
    );
  }

  public async listSiteBuilds(input: CursorPageInput): Promise<CursorPage<SiteBuildRecord>> {
    const limit = assertPageSize(input.limit);
    const kind = "admin-site-builds";
    const after = operationalCursor(input.after, kind);
    const boundary = after === undefined ? "" : "where (requested_at, id) < (?, ?)";
    const rows = await this.sql.all<SiteBuildRow>(
      `select * from site_builds ${boundary} order by requested_at desc, id desc limit ?`,
      ...(after === undefined ? [] : [after.timestamp, after.id]),
      limit + 1,
    );
    return operationalPage(
      rows,
      limit,
      (row) => encodeCursor(kind, row.requested_at, row.id),
      siteBuildRecord,
    );
  }

  public async getSiteBuild(buildId: SiteBuildId): Promise<SiteBuildRecord | null> {
    const row = await this.first<SiteBuildRow>("select * from site_builds where id = ?", buildId);
    return row === undefined ? null : siteBuildRecord(row);
  }

  /** Loads one entry with its draft and published snapshots, or `null`. */
  public async loadEntry(id: string): Promise<ContentEntry | null> {
    const active = `with entry as (${ACTIVE_ENTRY_BY_ID_SQL})`;
    const snapshots =
      "select draft_snapshot_id from entry union all select published_snapshot_id from entry";
    // Membership and the selected snapshots must come from the same read transaction.
    const [[entries, values, blocks]] = await this.sql.readGroups(
      [
        { sql: ACTIVE_ENTRY_BY_ID_SQL, params: [id] },
        { sql: `${active} ${SNAPSHOT_COLUMNS_SQL} where s.id in (${snapshots})`, params: [id] },
        {
          sql: `${active} ${BLOCK_COLUMNS_SQL} where snapshot_id in (${snapshots}) order by snapshot_id, position`,
          params: [id],
        },
      ],
      () => [],
    );
    const stored = storedSnapshots(values as readonly SnapshotRow[], blocks as readonly BlockRow[]);
    return (
      hydrateEntries(entries as readonly EntryRow[], stored, this.resolveModel).get(id) ?? null
    );
  }

  /** First row of a statement that selects at most one row. */
  private async first<Row>(sql: string, ...params: readonly unknown[]): Promise<Row | undefined> {
    return (await this.sql.all<Row>(sql, ...params))[0];
  }

  private async readPublic<T>(
    selection: PublicSelection,
    project: PublicProjector<T>,
  ): Promise<CursorPage<T>> {
    const [rows] = await this.sql.readGroups(publicReadStatements(selection), () => []);
    return assemblePublicPage(selection, rows, this.resolveModel, project);
  }
}
