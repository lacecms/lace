import { randomUUID } from "node:crypto";
import { SqlPublicationSchedules } from "../publication/schedules.js";
import { SqlPublicationGroups } from "../publication/group-repository.js";
import { SqlTrashGroups } from "../trash-groups/repository.js";
import { SqlPreviewRepository } from "../preview/repository.js";
import { executeWritePlan } from "./write-plan.js";
import type { ListMediaTagsInput, MediaTagCount } from "@lacecms/application";
import { collectionListPlan } from "../content/collection-list.js";
import { purgeExpiredIdempotencyRecordsStatement } from "../publication/idempotency.js";
import { NODE_LIST_QUERY_LIMITS } from "@lacecms/content";
import type { CollectionListRow } from "../content/collection-list.js";
import type {
  ActorSummary,
  ApplyConfigurationSynchronizationInput,
  ApplyConfigurationSynchronizationResult,
  BuildContentExportPage,
  ClaimDispatcherEventsInput,
  CompleteDispatcherLeaseInput,
  ContentCommandResult,
  DeleteContentEntryResult,
  ContentLinkReadPort,
  ContentReferenceReadPort,
  ReferenceTargetQuery,
  ReferenceImpactQuery,
  ContentEntryCommandPort,
  ContentEntryListPage,
  ContentEntryReadPort,
  ApplyConfigurationSyncBlockMigrationsInput,
  ConfigurationSyncApplyPort,
  ConfigurationSyncMigrationCounts,
  ConfigurationSyncMigrationPage,
  ConfigurationSyncMigrationScanInput,
  ConfigurationSyncSnapshotPage,
  ConfigurationSyncSnapshotScanInput,
  ConfigurationSyncStateReadPort,
  CreateContentEntryInput,
  CreateMediaMetadataInput,
  CursorPage,
  CursorPageInput,
  DispatcherLease,
  DispatcherLeasePort,
  ExportBuildContentPageInput,
  ListContentEntriesInput,
  ListMediaInput,
  LoadMediaUsageInput,
  MediaCatalogItem,
  MediaCatalogPort,
  ListPublicContentInput,
  LoadContentEntryInput,
  MarkMediaForDeletionInput,
  MarkMediaForDeletionResult,
  MediaCommandPort,
  MediaDeletionDispatchPort,
  MediaListPort,
  MediaReadPort,
  MediaUploadOwnership,
  MediaUploadOwnershipPort,
  OperationsMaintenancePort,
  MediaUsageEntry,
  MoveToTrashCommand,
  PublishContentEntryCommand,
  PublishContentEntryResult,
  PublicContentEntry,
  PublicRecordContent,
  PublicGlobalContent,
  PublicContentReadPort,
  RevertContentDraftCommand,
  SaveCompleteDraftInput,
  SaveDetachedDraftInput,
  RetryDispatcherLeaseInput,
  UnpublishContentEntryCommand,
  UnpublishContentEntryResult,
  UpdateMediaMetadataInput,
  UpdateMediaMetadataResult,
  BuildQueueReceipt,
  EnqueueSiteBuildInput,
  SiteBuildCommandPort,
  SiteBuildReadPort,
  SiteBuildRecord,
  SiteBuildDispatchPort,
  SiteBuildWorkLease,
  StoredContentModelState,
  TrashListQuery,
  TrashCommandPort,
  TrashReadPort,
} from "@lacecms/application";
import { SqlContentReader } from "../reads/content-reader.js";
import type { ContentModelResolver, TotalsRow } from "../content/entries.js";
import type {
  ActorId,
  ContentEntry,
  ContentModelKey,
  DraftSnapshot,
  MediaId,
  MediaMetadata,
  PublishedSnapshot,
  UnixMilliseconds,
} from "@lacecms/domain";
import type Database from "better-sqlite3";
import { nodeContentReadSql } from "./sql.js";
import type { NodeRepositoryOptions } from "./base.js";
import { NodeConfigurationSync } from "./configuration-sync.js";
import { NodeDispatcherLeases } from "./dispatch.js";
import { NodeEntryCommands } from "./entries.js";
import { NodeMediaCommands } from "./media.js";
import { NodeSiteBuilds } from "./site-builds.js";
import { SqlEntryTrash } from "../content/trash-repository.js";
import { sqliteWriteError } from "../shared/write-errors.js";
import type {
  PurgeDueTrashEntryCommand,
  PurgeTrashEntryCommand,
  RestoreTrashEntryCommand,
  TrashExpiryPort,
} from "@lacecms/application";

/** Node SQLite content persistence with shared reads and native transactions. */
export class NodeContentRepository
  implements
    ContentLinkReadPort,
    ContentReferenceReadPort,
    ContentEntryCommandPort,
    ContentEntryReadPort,
    TrashReadPort,
    TrashCommandPort,
    TrashExpiryPort,
    ConfigurationSyncApplyPort,
    ConfigurationSyncStateReadPort,
    DispatcherLeasePort,
    MediaCommandPort,
    MediaCatalogPort,
    MediaDeletionDispatchPort,
    MediaListPort,
    MediaReadPort,
    MediaUploadOwnershipPort,
    OperationsMaintenancePort,
    PublicContentReadPort,
    SiteBuildCommandPort,
    SiteBuildReadPort,
    SiteBuildDispatchPort
{
  private readonly configurationSync: NodeConfigurationSync;
  private readonly entries: NodeEntryCommands;
  private readonly media: NodeMediaCommands;
  private readonly dispatch: NodeDispatcherLeases;
  private readonly siteBuilds: NodeSiteBuilds;

  private readonly reader: SqlContentReader;
  private readonly trash: SqlEntryTrash;
  public readonly publicationSchedules: SqlPublicationSchedules;
  public readonly publicationGroups: SqlPublicationGroups;
  public readonly trashGroups: SqlTrashGroups;
  public readonly preview: SqlPreviewRepository;

  public constructor(
    private readonly connection: Database.Database,
    resolveModel: ContentModelResolver,
    options: NodeRepositoryOptions = {},
  ) {
    const sql = nodeContentReadSql(connection);
    this.reader = new SqlContentReader(sql, resolveModel);
    this.trash = new SqlEntryTrash(
      sql,
      async (plan) => {
        try {
          return executeWritePlan(connection, plan, options.beforeMutation);
        } catch (error) {
          return sqliteWriteError(error, false, "SQLite");
        }
      },
      resolveModel,
      options.resolveTrashModel,
    );
    this.publicationSchedules = new SqlPublicationSchedules(
      sql.all,
      async (plan) => executeWritePlan(connection, plan, options.beforeMutation),
      options.nextId ?? randomUUID,
    );
    this.publicationGroups = new SqlPublicationGroups(
      sql,
      async (plan) => executeWritePlan(connection, plan, options.beforeMutation),
      options.nextId ?? randomUUID,
    );
    this.trashGroups = new SqlTrashGroups(
      sql,
      async (plan) => executeWritePlan(connection, plan, options.beforeMutation),
      options.nextId ?? randomUUID,
      options.resolveTrashModel,
    );
    this.preview = new SqlPreviewRepository(
      sql,
      async (plan) => executeWritePlan(connection, plan, options.beforeMutation),
      this.reader,
    );
    const parts = [connection, resolveModel, options, this.reader] as const;
    this.configurationSync = new NodeConfigurationSync(...parts);
    this.entries = new NodeEntryCommands(...parts);
    this.media = new NodeMediaCommands(...parts);
    this.dispatch = new NodeDispatcherLeases(...parts);
    this.siteBuilds = new NodeSiteBuilds(...parts);
  }

  public readReferenceImpact(query: ReferenceImpactQuery & { readonly actorId: string }) {
    return this.reader.readReferenceImpact(query);
  }
  public resolveReferenceTargets(ids: readonly string[], includeTrash?: boolean) {
    return this.reader.resolveReferenceTargets(ids, includeTrash);
  }
  public listReferenceTargets(query: ReferenceTargetQuery) {
    return this.reader.listReferenceTargets(query);
  }
  public resolveLinkTargets(ids: readonly string[]) {
    return this.reader.resolveLinkTargets(ids);
  }
  public listLinkTargets(input: import("@lacecms/application").LinkTargetQuery) {
    return this.reader.listLinkTargets(input);
  }
  public readLinkImpact(
    input: import("@lacecms/application").LinkImpactQuery & { readonly actorId: string },
  ) {
    return this.reader.readLinkImpact(input);
  }

  public readConfigurationSyncReferenceRevision(): Promise<number> {
    return this.configurationSync.readConfigurationSyncReferenceRevision();
  }

  public inspectConfigurationSyncReferences(
    input: import("@lacecms/application").ConfigurationSyncReferenceInspection,
  ) {
    return this.configurationSync.inspectConfigurationSyncReferences(input);
  }

  public async readConfigurationSyncState(): Promise<readonly StoredContentModelState[]> {
    return this.configurationSync.readConfigurationSyncState();
  }

  public async readConfigurationSyncSnapshots(
    input: ConfigurationSyncSnapshotScanInput,
  ): Promise<ConfigurationSyncSnapshotPage> {
    return this.configurationSync.readConfigurationSyncSnapshots(input);
  }

  public async readConfigurationSyncMigrationEntries(
    input: ConfigurationSyncMigrationScanInput,
  ): Promise<ConfigurationSyncMigrationPage> {
    return this.configurationSync.readConfigurationSyncMigrationEntries(input);
  }

  public async applyConfigurationSyncBlockMigrations(
    input: ApplyConfigurationSyncBlockMigrationsInput,
  ): Promise<ConfigurationSyncMigrationCounts> {
    return this.configurationSync.applyConfigurationSyncBlockMigrations(input);
  }

  public async applyConfigurationSynchronization(
    input: ApplyConfigurationSynchronizationInput,
  ): Promise<ApplyConfigurationSynchronizationResult> {
    return this.configurationSync.applyConfigurationSynchronization(input);
  }

  public async create(input: CreateContentEntryInput): Promise<ContentCommandResult> {
    return this.entries.create(input);
  }

  public async saveDetachedDraft(input: SaveDetachedDraftInput) {
    return this.entries.saveDetachedDraft(input);
  }

  public async saveCompleteDraft(input: SaveCompleteDraftInput): Promise<ContentCommandResult> {
    return this.entries.saveCompleteDraft(input);
  }

  public async publish(input: PublishContentEntryCommand): Promise<PublishContentEntryResult> {
    return this.entries.publish(input);
  }

  public async unpublish(
    input: UnpublishContentEntryCommand,
  ): Promise<UnpublishContentEntryResult> {
    return this.entries.unpublish(input);
  }

  public async revertDraft(input: RevertContentDraftCommand): Promise<ContentCommandResult> {
    return this.entries.revertDraft(input);
  }

  public async delete(
    input: import("@lacecms/application").DeleteContentEntryInput,
  ): Promise<DeleteContentEntryResult> {
    return this.entries.delete(input);
  }

  public moveToTrash(input: MoveToTrashCommand) {
    return this.entries.moveToTrash(input);
  }

  public restoreTrashEntry(input: RestoreTrashEntryCommand) {
    return this.trash.restoreTrashEntry(input);
  }

  public purgeTrashEntry(input: PurgeTrashEntryCommand) {
    return this.trash.purgeTrashEntry(input);
  }

  public listDueTrash(now: UnixMilliseconds, limit: number) {
    return this.trash.listDueTrash(now, limit);
  }

  public purgeDueTrashEntry(input: PurgeDueTrashEntryCommand) {
    return this.trash.purgeDueTrashEntry(input);
  }

  public async markForDeletion(
    input: MarkMediaForDeletionInput,
  ): Promise<MarkMediaForDeletionResult> {
    return this.media.markForDeletion(input);
  }

  public async retryDeletion(
    input: MarkMediaForDeletionInput,
  ): Promise<MarkMediaForDeletionResult> {
    return this.media.retryDeletion(input);
  }

  public async updateMediaMetadata(
    input: UpdateMediaMetadataInput,
  ): Promise<UpdateMediaMetadataResult> {
    return this.media.updateMediaMetadata(input);
  }

  public async claim(input: ClaimDispatcherEventsInput): Promise<readonly DispatcherLease[]> {
    return this.dispatch.claim(input);
  }

  public async complete(input: CompleteDispatcherLeaseInput): Promise<void> {
    return this.dispatch.complete(input);
  }

  public async retry(input: RetryDispatcherLeaseInput): Promise<void> {
    return this.dispatch.retry(input);
  }

  public async loadDeletingMedia(id: string): Promise<MediaMetadata | null> {
    return this.reader.loadDeletingMedia(id);
  }

  public async completeMediaDeletion(input: {
    readonly completedAt: number;
    readonly leaseId: string;
    readonly mediaId: string;
  }): Promise<void> {
    return this.media.completeMediaDeletion(input);
  }

  public async failMediaDeletion(input: {
    readonly failedAt: number;
    readonly leaseId: string;
    readonly mediaId: string;
    readonly sanitizedError: string;
    readonly terminal: boolean;
    readonly retryAt?: number;
  }): Promise<void> {
    return this.media.failMediaDeletion(input);
  }

  public async createMedia(input: CreateMediaMetadataInput): Promise<MediaMetadata> {
    return this.media.createMedia(input);
  }

  public async load(input: LoadContentEntryInput): Promise<ContentEntry | null> {
    return this.reader.load(input);
  }

  public loadDraftForEdit(input: LoadContentEntryInput) {
    return this.reader.loadDraftForEdit(input);
  }

  public async loadDraft(input: LoadContentEntryInput): Promise<DraftSnapshot | null> {
    return this.reader.loadDraft(input);
  }

  public async loadPublished(input: LoadContentEntryInput): Promise<PublishedSnapshot | null> {
    return this.reader.loadPublished(input);
  }

  public async describeActors(ids: readonly ActorId[]): Promise<readonly ActorSummary[]> {
    return this.reader.describeActors(ids);
  }

  public async list(input: ListContentEntriesInput): Promise<ContentEntryListPage> {
    const plan = await collectionListPlan({ ...input, listQueryLimits: NODE_LIST_QUERY_LIMITS });
    const rows = this.connection
      .prepare(plan.items.sql)
      .all(
        Object.fromEntries(plan.items.params.map((value, index) => [String(index + 1), value])),
      ) as readonly CollectionListRow[];
    const totals = this.connection
      .prepare(plan.totals.sql)
      .get(
        Object.fromEntries(plan.totals.params.map((value, index) => [String(index + 1), value])),
      ) as TotalsRow;
    return plan.page(rows, totals);
  }

  public listTrash(query: TrashListQuery) {
    return this.reader.listTrash(query, NODE_LIST_QUERY_LIMITS);
  }

  public async listPublic(input: ListPublicContentInput): Promise<CursorPage<PublicContentEntry>> {
    return this.reader.listPublic(input);
  }

  public async listPublicRecords(
    input: ListPublicContentInput,
  ): Promise<CursorPage<PublicRecordContent>> {
    return this.reader.listPublicRecords(input);
  }

  public async publishedContentVersion(): Promise<number> {
    return this.reader.publishedContentVersion();
  }

  public async loadPublic(path: string): Promise<PublicContentEntry | null> {
    return this.reader.loadPublic(path);
  }

  public async loadPublicGlobal(modelKey: ContentModelKey): Promise<PublicGlobalContent | null> {
    return this.reader.loadPublicGlobal(modelKey);
  }

  public async loadPublicMedia(id: string): Promise<MediaMetadata | null> {
    return this.reader.loadPublicMedia(id);
  }

  public async loadMediaMany(ids: readonly string[]): Promise<readonly MediaMetadata[]> {
    return this.reader.loadMediaMany(ids);
  }

  public async loadMedia(id: string): Promise<MediaMetadata | null> {
    return this.reader.loadMedia(id);
  }

  public checkMediaUploadOwnership(id: MediaId, storageKey: string): Promise<MediaUploadOwnership> {
    return this.reader.checkMediaUploadOwnership(id, storageKey);
  }

  public async listMedia(input: ListMediaInput): Promise<CursorPage<MediaCatalogItem>> {
    return this.reader.listMedia(input);
  }

  public async listMediaTags(input: ListMediaTagsInput): Promise<CursorPage<MediaTagCount>> {
    return this.reader.listMediaTags(input);
  }

  public async loadMediaCatalogItem(id: string): Promise<MediaCatalogItem | null> {
    return this.reader.loadMediaCatalogItem(id);
  }

  public async loadDetachDrafts(id: string) {
    return this.reader.loadDetachDrafts(id);
  }

  public async loadMediaUsage(input: LoadMediaUsageInput): Promise<readonly MediaUsageEntry[]> {
    return this.reader.loadMediaUsage(input);
  }

  public async exportBuildContentPage(
    input: ExportBuildContentPageInput,
  ): Promise<BuildContentExportPage> {
    return this.reader.exportBuildContentPage(input);
  }

  public listSiteBuilds(input: CursorPageInput): Promise<CursorPage<SiteBuildRecord>> {
    return this.reader.listSiteBuilds(input);
  }

  public async getSiteBuild(
    buildId: import("@lacecms/domain").SiteBuildId,
  ): Promise<SiteBuildRecord | null> {
    return this.reader.getSiteBuild(buildId);
  }

  public async requestBuild(input: EnqueueSiteBuildInput): Promise<BuildQueueReceipt> {
    return this.siteBuilds.requestBuild(input);
  }

  public async claimSiteBuilds(input: {
    readonly limit: number;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
  }): Promise<readonly SiteBuildWorkLease[]> {
    return this.siteBuilds.claimSiteBuilds(input);
  }

  public async renewSiteBuildLease(input: {
    readonly leaseId: import("@lacecms/application").DispatcherLeaseId;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
  }): Promise<boolean> {
    return this.siteBuilds.renewSiteBuildLease(input);
  }

  public async recordSiteBuildAccepted(input: {
    readonly leaseId: import("@lacecms/application").DispatcherLeaseId;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
    readonly providerBuildId?: string;
  }): Promise<void> {
    return this.siteBuilds.recordSiteBuildAccepted(input);
  }

  public async recordSiteBuildTracking(input: {
    readonly leaseId: import("@lacecms/application").DispatcherLeaseId;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
    readonly providerBuildId: string;
  }): Promise<void> {
    return this.siteBuilds.recordSiteBuildTracking(input);
  }

  public async recordSiteBuildSuccess(input: {
    readonly leaseId: import("@lacecms/application").DispatcherLeaseId;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
  }): Promise<void> {
    return this.siteBuilds.recordSiteBuildSuccess(input);
  }

  public async recordSiteBuildFailure(input: {
    readonly leaseId: import("@lacecms/application").DispatcherLeaseId;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
    readonly reason: string;
    readonly path?: string;
    readonly retryAt?: import("@lacecms/domain").UnixMilliseconds;
    readonly terminal: boolean;
  }): Promise<void> {
    return this.siteBuilds.recordSiteBuildFailure(input);
  }

  public async completeTrackedSiteBuild(input: {
    readonly buildId: import("@lacecms/domain").SiteBuildId;
    readonly providerBuildId: string;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
    readonly outcome: import("@lacecms/domain").TrackedSiteBuildOutcome;
    readonly reason?: string;
    readonly stage?: import("@lacecms/domain").SiteBuildProviderStage;
  }): Promise<void> {
    return this.siteBuilds.completeTrackedSiteBuild(input);
  }

  public async claimTrackedSiteBuildChecks(input: {
    readonly limit: number;
    readonly leaseMs: number;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
  }): Promise<readonly import("@lacecms/application").TrackedSiteBuildCheck[]> {
    return this.siteBuilds.claimTrackedSiteBuildChecks(input);
  }

  public async recordTrackedSiteBuildCheck(input: {
    readonly buildId: import("@lacecms/domain").SiteBuildId;
    readonly providerBuildId: string;
    readonly now: import("@lacecms/domain").UnixMilliseconds;
    readonly checkAfter: import("@lacecms/domain").UnixMilliseconds;
    readonly stage?: import("@lacecms/domain").SiteBuildProviderStage;
  }): Promise<boolean> {
    return this.siteBuilds.recordTrackedSiteBuildCheck(input);
  }
  public async purgeExpiredIdempotencyRecords(now: number, limit: number): Promise<number> {
    const statement = purgeExpiredIdempotencyRecordsStatement(now, limit);
    return Number(this.connection.prepare(statement.sql).run(...statement.params).changes);
  }
}
