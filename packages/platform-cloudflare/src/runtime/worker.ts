import { composePublicationQueue, type PublicationBatch } from "./publication-queue.js";
import { composeScheduleQueue } from "./schedule-queue.js";
import { composeTrashQueue } from "./trash-queue.js";
import { createD1OAuthPersistence } from "../security/oauth.js";
import { engineVersion } from "./release-version.js";
import { CLOUDFLARE_LIST_QUERY_LIMITS } from "@lacecms/content";
import {
  MEDIA_DELETE_REQUESTED,
  SITE_BUILD_DEBOUNCE_MS,
  SITE_BUILD_REQUESTED,
  createOutboxDispatchers,
  SiteBuildTracker,
  PreviewPackages,
  maintainPreviewDelivery,
  reconcileMediaThumbnails,
  EntryTrashGroupUseCases,
  TrashMaintenance,
} from "@lacecms/application";
import type {
  BuildTriggerResult,
  Cache,
  Clock,
  ImageInspector,
  MediaDeletionDispatcher,
  SiteBuildDispatcher,
  SiteBuildTrigger,
  EmailSender,
  PreviewRunner,
  MediaThumbnails,
  ThumbnailGenerator,
} from "@lacecms/application";
import { createCloudflareEmailSender, type SendEmailBinding } from "./email.js";
import {
  TrustedClientAddresses,
  createBetterAuthBoundary,
  createImportActorResolver,
  createPreviewAccess,
} from "@lacecms/auth";
// Load the auth graph before the SDK: their shared Zod ESM initialization
// otherwise runs after SDK schemas in a combined esbuild bundle.
import { createMcpContentHandler } from "@lacecms/mcp";
import { normalizeTrashRetentionPolicy } from "@lacecms/config";
import type {
  ContentModelDefinition,
  NormalizedConfig,
  TrashRetentionPolicy,
} from "@lacecms/config";
import { betterAuthSchema, checkedInMigrations, IDEMPOTENCY_PURGE_LIMIT } from "@lacecms/db";
import { unixMilliseconds } from "@lacecms/domain";
import {
  composeLaceServices,
  contentModelResolver,
  createEmailSender,
  createLaceApp,
  parsePublicationGroupDelivery,
  parsePublicationScheduleDelivery,
  parseTrashGroupDelivery,
  type EmailSettings,
  type ReadinessProbe,
  type ServerLogger,
} from "@lacecms/server";
import { drizzle } from "drizzle-orm/d1";
import { ulid } from "ulid";
import { createCloudflareAdminAssets } from "./admin-assets.js";
import { CloudflareKvCache, NoopCloudflareCache } from "./cache.js";
import * as postCommitScope from "./post-commit-scope.js";
import { backupRunnerPath } from "@lacecms/server";
import { backupUnavailable, workerBackup, type WorkerBackupBinding } from "./backup-binding.js";
import { trackBackupBindings, withBackupRequest, withBackupSchedule } from "./backup-permits.js";
import { D1ContentRepository } from "../repository/repository.js";
import { DeployHookSiteBuildTrigger } from "../deploy/deploy-hook.js";
import { PagesDeploymentStatusReader } from "../deploy/pages-deployments.js";
import { D1FixedWindowRateLimiter, D1SecurityService } from "../security/service.js";
import type { D1Database } from "../d1/database.js";
import { WorkerImageInspector } from "../media/image-inspector.js";
import { CloudflareR2ObjectStorage } from "../media/r2-storage.js";
import { composeCloudflarePreview } from "./preview.js";
import { CloudflarePreviewBlobStorage } from "../media/preview-r2.js";
import { CloudflareImagesThumbnailGenerator } from "../media/thumbnail-images.js";
import { CloudflareThumbnailStorage } from "../media/thumbnail-r2.js";
import {
  CloudflareEnvironmentError,
  parseCloudflareSettings,
  type CloudflareSettings,
  type CloudflareWorkerEnv,
} from "./settings.js";

/** Structural subset of the Worker execution context. */
export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** Bounded per-invocation claims keep a scheduled run inside the D1 query budget. */
export const SCHEDULED_SITE_BUILD_CLAIMS = 1;
export const SCHEDULED_MEDIA_DELETION_CLAIMS = 5;
/** Tracked provider deployments checked per scheduled run (one Pages request each). */
export const SCHEDULED_TRACKING_CHECKS = 5;
/** Dedicated invocation leaves the publication and preview query budgets independent. */
export const PREVIEW_MAINTENANCE_CRON = "*/2 * * * *";
/** Trash runs separately from the other scheduled dispatchers. */
export const TRASH_MAINTENANCE_CRON = "*/3 * * * *";
// Authenticated mutation requests share their statement allowance with this pass.
const POST_COMMIT_MEDIA_CLAIMS = 2;
const POST_COMMIT_BUILD_DELAY_MS = SITE_BUILD_DEBOUNCE_MS + 250;

export interface WorkerOperationalLogger {
  info?(entry: Record<string, string>): void;
  error(entry: Record<string, string>): void;
}

export interface CreateCloudflareWorkerInput {
  /** Internal preview delivery fixtures can supply a viewer without admission. */
  readonly previewOrigin?: URL;
  readonly previewExecutor?: Pick<PreviewRunner, "stop">;
  readonly previewGitHubFetch?: typeof fetch;
  readonly buildTrigger?: (settings: CloudflareSettings) => SiteBuildTrigger;
  readonly clock?: Clock;
  readonly config: NormalizedConfig<readonly ContentModelDefinition[]>;
  /** Overrides the sender composed from the Worker's email settings. */
  readonly email?: (settings: CloudflareSettings) => EmailSender;
  readonly imageInspector?: ImageInspector;
  readonly thumbnailGenerator?: ThumbnailGenerator;
  readonly logger?: ServerLogger;
  readonly operationalLogger?: WorkerOperationalLogger;
  readonly postCommitBuildDelayMs?: number;
}

export interface CloudflareRuntime {
  readonly trash: TrashRetentionPolicy;
  readonly trashGroups: EntryTrashGroupUseCases;
  readonly trashQueue: ReturnType<typeof composeTrashQueue>;
  readonly maintainTrash: () => Promise<void>;
  readonly scheduleQueue: ReturnType<typeof composeScheduleQueue>;
  readonly publication: ReturnType<typeof composePublicationQueue>;
  readonly previewPackages?: PreviewPackages;
  /** Internal composition for checkpoint acceptance and the later admin surface. */
  readonly createPreview?: ReturnType<typeof composeCloudflarePreview>["create"];
  readonly maintainPreview: () => Promise<void>;
  readonly clients: TrustedClientAddresses;
  readonly maintainOAuth: () => Promise<void>;
  /** Purges one bounded batch of expired idempotency records, on OAuth phase-2 minutes only. */
  readonly maintainOperations: () => Promise<void>;
  readonly maintainThumbnails: () => Promise<void>;
  readonly app: ReturnType<typeof createLaceApp>;
  readonly buildDispatcher: SiteBuildDispatcher;
  readonly buildTracker: SiteBuildTracker;
  readonly cache: Cache;
  readonly deletionDispatcher: MediaDeletionDispatcher;
  readonly repository: D1ContentRepository;
  readonly thumbnails?: MediaThumbnails;
  readonly security: D1SecurityService;
  readonly settings: CloudflareSettings;
}

export interface CloudflareWorker {
  queue(
    batch: PublicationBatch,
    env: CloudflareWorkerEnv,
    ctx: WorkerExecutionContext,
  ): Promise<void>;
  fetch(request: Request, env: CloudflareWorkerEnv, ctx: WorkerExecutionContext): Promise<Response>;
  runtime(env: CloudflareWorkerEnv): CloudflareRuntime;
  scheduled(
    controller: unknown,
    env: CloudflareWorkerEnv,
    ctx: WorkerExecutionContext,
  ): Promise<void>;
}

/** Without a deploy hook, dispatch records the Node "trigger unavailable" outcome. */
export class UnavailableSiteBuildTrigger implements SiteBuildTrigger {
  public async trigger(): Promise<BuildTriggerResult> {
    return { status: "failed", reason: "trigger_unavailable" };
  }
}

export class SystemWorkerClock implements Clock {
  public now() {
    return unixMilliseconds(Date.now());
  }
}

class D1Readiness implements ReadinessProbe {
  public constructor(private readonly database: D1Database) {}

  public async isReady(): Promise<boolean> {
    try {
      const installed = await this.database
        .prepare("select name from d1_migrations")
        .all<{ name: string }>();
      const names = new Set(installed.results.map((row) => row.name));
      return checkedInMigrations.every((migration) => names.has(migration.name));
    } catch {
      return false;
    }
  }
}

const defaultOperationalLogger: WorkerOperationalLogger = Object.freeze({
  info: (entry: Record<string, string>) => console.info(JSON.stringify(entry)),
  error: (entry: Record<string, string>) => console.error(JSON.stringify(entry)),
});

/** Composes the configured provider; the binding is the only Worker-specific one. */
export function createWorkerEmailSender(
  settings: EmailSettings = { provider: "none" },
  binding?: SendEmailBinding,
): EmailSender {
  return createEmailSender(settings, {
    runtimeSender: (configured) => {
      if (configured.provider !== "cloudflare" || binding === undefined)
        throw new Error(`Email provider ${configured.provider} is unavailable on the Worker.`);
      return createCloudflareEmailSender({
        binding,
        from: configured.from,
        timeoutMs: configured.timeoutMs,
      });
    },
  });
}

function unavailableResponse(): Response {
  return Response.json(
    { error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } },
    { status: 503 },
  );
}

function wait(delayMs: number): Promise<void> {
  const timers = globalThis as unknown as {
    setTimeout(callback: () => void, delay: number): unknown;
  };
  return new Promise((resolve) => timers.setTimeout(resolve, delayMs));
}

function defaultBuildTrigger(settings: CloudflareSettings): SiteBuildTrigger {
  return settings.deployHookUrl === undefined
    ? new UnavailableSiteBuildTrigger()
    : new DeployHookSiteBuildTrigger({
        timeoutMs: settings.deployHookTimeoutMs,
        tracked: settings.pagesTracking !== undefined,
        url: settings.deployHookUrl,
      });
}

/** Creates the Worker composition from D1, R2, optional KV, assets, and secrets. */
export function createCloudflareRuntime(
  settings: CloudflareSettings,
  input: CreateCloudflareWorkerInput,
  backupBinding?: WorkerBackupBinding,
): CloudflareRuntime {
  const logger = input.operationalLogger ?? defaultOperationalLogger;
  const clock = input.clock ?? new SystemWorkerClock();
  const trash = normalizeTrashRetentionPolicy(input.config.runtime.trash, clock.now());
  const ids = { next: () => ulid() };
  const repository = new D1ContentRepository(
    settings.database,
    contentModelResolver(input.config),
    {
      nextId: () => ids.next(),
      onOutboxWork: postCommitScope.markOutboxWork,
      resolveTrashModel: (key) => input.config.runtime.content.find((model) => model.key === key),
    },
  );
  const clients = new TrustedClientAddresses();
  const security = new D1SecurityService(settings.database, () => clock.now());
  const sensitiveLimiter = new D1FixedWindowRateLimiter(settings.database, settings.authSecret);
  const cache =
    settings.cache === undefined
      ? new NoopCloudflareCache()
      : new CloudflareKvCache(settings.cache);
  const storage = new CloudflareR2ObjectStorage(settings.media, {
    publicBaseUrl: settings.publicBaseUrl,
    timeoutMs: settings.storageTimeoutMs,
  });
  const thumbnailStorage = new CloudflareThumbnailStorage(
    settings.media,
    settings.storageTimeoutMs,
  );
  const thumbnailGenerator =
    input.thumbnailGenerator ??
    (settings.images && new CloudflareImagesThumbnailGenerator(settings.images));
  const dispatchers = createOutboxDispatchers({
    mediaDeletion: {
      clock,
      logger: { error: (entry) => logger.error({ component: "media-deletion", ...entry }) },
      storage,
      thumbnails: thumbnailStorage,
      work: repository,
    },
    siteBuild: {
      clock,
      logger: { error: (entry) => logger.error({ component: "site-build", ...entry }) },
      trigger: input.buildTrigger?.(settings) ?? defaultBuildTrigger(settings),
      work: repository,
    },
  });
  const tracking = settings.pagesTracking;
  const buildTracker = new SiteBuildTracker({
    clock,
    logger: { error: (entry) => logger.error({ component: "site-build-tracking", ...entry }) },
    ...(tracking === undefined
      ? {}
      : {
          reader: new PagesDeploymentStatusReader({
            accountId: tracking.accountId,
            apiBaseUrl: tracking.apiBaseUrl,
            apiToken: tracking.apiToken,
            projectName: tracking.projectName,
          }),
          timeoutMs: tracking.timeoutMs,
        }),
    work: repository,
  });
  const mcpEnabled = settings.mcpEnabled ?? false;
  const oauth = createD1OAuthPersistence(settings.database);
  const auth = createBetterAuthBoundary({
    clientAddress: (request) => clients.get(request),
    database: drizzle(settings.database as never),
    origin: settings.publicBaseUrl,
    production: settings.production,
    schema: betterAuthSchema,
    secret: settings.authSecret,
    ...(mcpEnabled ? { oauth: { persistence: oauth } } : {}),
  });
  const services = composeLaceServices({
    scheduleIntakeEnabled: () =>
      Boolean(
        settings.scheduleIntakeEnabled &&
        settings.scheduleProcessingEnabled &&
        settings.publicationQueue,
      ),
    auth: {
      boundary: auth,
      importActors: createImportActorResolver({
        origin: settings.publicBaseUrl,
        production: settings.production,
        security,
      }),
    },
    clock,
    config: input.config,
    email:
      input.email?.(settings) ?? createWorkerEmailSender(settings.email, settings.emailBinding),
    http: {
      ...(settings.assets === undefined
        ? {}
        : { adminAssets: createCloudflareAdminAssets(settings.assets) }),
      ...(backupBinding && { backupCoordinator: backupBinding.publicCoordinator() }),
      buildSite: settings.buildSite ?? null,
      environment: { engineVersion, openApiTitle: "Lace API" },
      flags: { apiDocsEnabled: settings.apiDocsEnabled ?? false, mcpEnabled },
      maxBodyBytes: 1_048_576,
      publicBaseUrl: settings.publicBaseUrl,
      readiness: new D1Readiness(settings.database),
      requestIds: { next: () => ulid() },
      ...(input.logger === undefined ? {} : { requestLogger: input.logger }),
    },
    ids,
    imageInspector: input.imageInspector ?? new WorkerImageInspector(),
    limits: { clientAddress: (request) => clients.get(request), sensitive: sensitiveLimiter },
    listQueryLimits: CLOUDFLARE_LIST_QUERY_LIMITS,
    logger,
    mcp: {
      connections: oauth,
      createHandler: (content) => createMcpContentHandler({ content, version: engineVersion }),
    },
    repository,
    security,
    storage,
    thumbnails: {
      storage: thumbnailStorage,
      ...(thumbnailGenerator && { generator: thumbnailGenerator }),
    },
  });
  const previewOrigin = settings.preview?.origin ?? input.previewOrigin;
  const previewBlobs =
    previewOrigin &&
    new CloudflarePreviewBlobStorage(
      settings.preview?.bucket ?? settings.media,
      settings.storageTimeoutMs,
    );
  const previewPackages =
    previewBlobs && new PreviewPackages(previewBlobs, repository.preview, clock);
  const preview =
    settings.preview &&
    previewBlobs &&
    previewPackages &&
    composeCloudflarePreview({
      adminOrigin: settings.publicBaseUrl,
      config: input.config,
      settings: settings.preview,
      repository,
      clock,
      idGenerator: ids,
      blobs: previewBlobs,
      packages: previewPackages,
      media: services.media,
      ...(input.previewGitHubFetch && { fetcher: input.previewGitHubFetch }),
      log: (level, event) => logger[level]?.({ component: "preview", ...event }),
    });
  const publication = composePublicationQueue(
    repository.publicationGroups,
    services.content,
    clock,
    settings.publicationQueue,
    logger,
    settings.publicationAdmissionPaused,
  );
  const trashMaintenance = new TrashMaintenance({
    clock,
    expiry: repository,
    groups: repository.trashGroups.worker,
    retention: trash,
    logger,
  });
  const trashQueue = composeTrashQueue(
    trashMaintenance,
    (groupId) => repository.trashGroups.worker.nextTrashWake(groupId),
    clock,
    settings.publicationQueue,
    logger,
  );
  const trashGroups = new EntryTrashGroupUseCases(clock, repository.trashGroups, trashQueue.notify);
  const app = createLaceApp({
    publicationGroups: publication.access,
    ...services.appInput,
    trashGroups,
    ...(settings.reservedPreviewHostname && {
      reservedPreviewHostname: settings.reservedPreviewHostname,
    }),
    ...(previewOrigin && {
      previewArtifacts: previewPackages!,
      preview: createPreviewAccess({
        admin: settings.publicBaseUrl,
        preview: previewOrigin,
        clock,
        secret: settings.authSecret,
        actors: auth.actors,
        persistence: repository.preview.access,
      }),
    }),
    ...(preview && { previewRunner: preview.transport }),
    ...((preview || settings.previewRequested) && {
      adminPreview:
        preview && previewOrigin
          ? { origin: previewOrigin.origin, create: preview.create, status: preview.status }
          : ("configuration-required" as const),
    }),
  });
  return Object.freeze({
    trash,
    trashGroups,
    trashQueue,
    maintainTrash: async () => {
      await trashMaintenance.advanceDueGroup();
      // Leave space for a member write and its retry record in the same D1 invocation.
      await trashMaintenance.cleanup(1);
    },
    publication,
    scheduleQueue: composeScheduleQueue(
      repository.publicationSchedules,
      services.content,
      clock,
      settings.scheduleProcessingEnabled ? settings.publicationQueue : undefined,
      logger,
    ),
    ...(preview && { createPreview: preview.create }),
    ...(previewPackages && { previewPackages }),
    maintainPreview: async () => {
      if (!previewBlobs) return;
      await preview
        ?.reconcile()
        .catch(() => logger.error({ component: "preview", reason: "reconciliation_failed" }));
      const failures = await maintainPreviewDelivery({
        repository: repository.preview,
        clock,
        blobs: previewBlobs,
        cleanupGraceMs: settings.storageTimeoutMs,
        runner: input.previewExecutor ?? preview ?? { stop: async () => "unconfirmed" },
        purgeExpiredAccess: (now, limit) =>
          repository.preview.access.purgeExpiredAccess(now, limit),
      });
      if (failures > 0) logger.error({ component: "preview", reason: "cleanup_failed" });
    },
    clients,
    maintainOAuth: () => {
      const now = Number(clock.now());
      // Rotate bounded maintenance phases; authorization expiry is checked eagerly.
      return oauth.cleanup(now, 20, maintenancePhase(now));
    },
    maintainOperations: async () => {
      const now = Number(clock.now());
      // Only OAuth phase 2 has two statements; the purge keeps a run within 50 D1 queries.
      if (maintenancePhase(now) !== 2) return;
      await repository.purgeExpiredIdempotencyRecords(now, IDEMPOTENCY_PURGE_LIMIT);
    },
    maintainThumbnails: async () => {
      const failures = await reconcileMediaThumbnails({
        media: repository,
        objects: storage,
        storage: thumbnailStorage,
      });
      if (failures > 0) logger.error({ component: "media-thumbnails", reason: "cleanup_failed" });
    },
    app,
    buildDispatcher: dispatchers[SITE_BUILD_REQUESTED],
    buildTracker,
    cache,
    deletionDispatcher: dispatchers[MEDIA_DELETE_REQUESTED],
    repository,
    ...(services.thumbnails && { thumbnails: services.thumbnails }),
    security,
    settings,
  });
}

/** The scheduled maintenance phase of a minute: OAuth cleanup rotates through 0, 1 and 2. */
function maintenancePhase(now: number): 0 | 1 | 2 {
  const minute = Math.floor(now / 60_000) % 3;
  return minute === 0 ? 0 : minute === 1 ? 1 : 2;
}

/**
 * Builds the Worker module handlers. The runtime is composed once per isolate
 * for each `env` object; scheduled runs are the durable recovery path and
 * post-commit `waitUntil` passes only reduce latency.
 */
export function createCloudflareWorker(input: CreateCloudflareWorkerInput): CloudflareWorker {
  const runtimes = new WeakMap<object, CloudflareRuntime | CloudflareEnvironmentError>();
  const logger = input.operationalLogger ?? defaultOperationalLogger;

  function resolve(env: CloudflareWorkerEnv): CloudflareRuntime | CloudflareEnvironmentError {
    const cached = runtimes.get(env);
    if (cached !== undefined) return cached;
    let value: CloudflareRuntime | CloudflareEnvironmentError;
    try {
      const backup = workerBackup(env);
      value = createCloudflareRuntime(
        parseCloudflareSettings(backup ? trackBackupBindings(env) : env),
        input,
        backup ?? undefined,
      );
    } catch (error) {
      if (!(error instanceof CloudflareEnvironmentError)) throw error;
      value = error;
    }
    runtimes.set(env, value);
    return value;
  }

  function configured(env: CloudflareWorkerEnv): CloudflareRuntime | undefined {
    const value = resolve(env);
    if (value instanceof CloudflareEnvironmentError) {
      logger.error({
        component: "worker",
        reason: "invalid_environment",
        variables: value.issues.map((issue) => issue.variable).join(","),
      });
      return undefined;
    }
    return value;
  }

  /** One dispatcher's failure is logged and never prevents the next from running. */
  async function dispatch(
    name:
      | "schedule-recovery"
      | "publication-recovery"
      | "media-deletion"
      | "site-build"
      | "site-build-tracking"
      | "oauth-cleanup"
      | "operations-cleanup"
      | "thumbnail-cleanup"
      | "trash-maintenance"
      | "preview-cleanup",
    run: () => Promise<void>,
  ): Promise<void> {
    try {
      await run();
    } catch {
      logger.error({ component: "dispatch", dispatcher: name, reason: "dispatch_failed" });
    }
  }

  async function postCommit(
    runtime: CloudflareRuntime,
    mediaClaims = POST_COMMIT_MEDIA_CLAIMS,
  ): Promise<void> {
    await dispatch("media-deletion", () => runtime.deletionDispatcher.runOnce(mediaClaims));
    await wait(input.postCommitBuildDelayMs ?? POST_COMMIT_BUILD_DELAY_MS);
    await dispatch("site-build", () =>
      runtime.buildDispatcher.runOnce(SCHEDULED_SITE_BUILD_CLAIMS),
    );
  }

  async function runScheduled(controller: unknown, env: CloudflareWorkerEnv) {
    const runtime = configured(env);
    if (runtime === undefined) return;
    const cron =
      controller && typeof controller === "object" && "cron" in controller
        ? controller.cron
        : undefined;
    if (cron === PREVIEW_MAINTENANCE_CRON) {
      await dispatch("preview-cleanup", () => runtime.maintainPreview());
      return;
    }
    if (cron === TRASH_MAINTENANCE_CRON) {
      await dispatch("trash-maintenance", () => runtime.maintainTrash());
      return;
    }
    await dispatch("oauth-cleanup", () => runtime.maintainOAuth());
    await dispatch("operations-cleanup", () => runtime.maintainOperations());
    await dispatch("site-build", () =>
      runtime.buildDispatcher.runOnce(SCHEDULED_SITE_BUILD_CLAIMS),
    );
    await dispatch("site-build-tracking", () =>
      runtime.buildTracker.runOnce(SCHEDULED_TRACKING_CHECKS),
    );
    await dispatch("media-deletion", () =>
      runtime.deletionDispatcher.runOnce(
        runtime.settings.publicationQueue
          ? SCHEDULED_MEDIA_DELETION_CLAIMS - 1
          : SCHEDULED_MEDIA_DELETION_CLAIMS,
      ),
    );
    await dispatch("publication-recovery", () => runtime.publication.recover());
    await dispatch("schedule-recovery", () => runtime.scheduleQueue.recover());
    await dispatch("thumbnail-cleanup", () => runtime.maintainThumbnails());
  }

  return Object.freeze({
    async fetch(request: Request, env: CloudflareWorkerEnv, ctx: WorkerExecutionContext) {
      const backup = workerBackup(env);
      if (new URL(request.url).pathname === backupRunnerPath)
        return backup ? backup.control(request) : new Response(null, { status: 404 });
      if (backup === null) return backupUnavailable();
      const serve = async (defer: (promise: Promise<unknown>) => void) => {
        const runtime = configured(env);
        if (runtime === undefined) return unavailableResponse();
        // Direct runtime.app calls have no trusted client identity.
        runtime.clients.set(request, request.headers.get("cf-connecting-ip"));
        return postCommitScope.run(
          () => defer(postCommit(runtime)),
          () =>
            runtime.app.fetch(request, env, {
              passThroughOnException: () => undefined,
              props: undefined,
              waitUntil: defer,
            }),
        );
      };
      const defer = (task: Promise<unknown>) => ctx.waitUntil(task);
      return backup ? withBackupRequest(backup, defer, serve) : serve(defer);
    },
    runtime(env: CloudflareWorkerEnv): CloudflareRuntime {
      const value = resolve(env);
      if (value instanceof CloudflareEnvironmentError) throw value;
      return value;
    },
    async queue(batch: PublicationBatch, env: CloudflareWorkerEnv) {
      const backup = workerBackup(env);
      const consume = async () => {
        const runtime = configured(env);
        if (!runtime) throw new Error("Worker unavailable.");
        const [message, ...rest] = batch.messages;
        for (const extra of rest) extra.retry({ delaySeconds: 1 });
        if (!message) return;
        const schedule = parsePublicationScheduleDelivery(message.body);
        // A maximum scheduled publication leaves room for one media claim and one build.
        let dispatchWork: Promise<void> | undefined;
        try {
          await postCommitScope.run(
            () => {
              dispatchWork = postCommit(runtime, schedule ? 1 : POST_COMMIT_MEDIA_CLAIMS);
            },
            async () => {
              if (schedule) return runtime.scheduleQueue.consume(message, schedule);
              const trash = parseTrashGroupDelivery(message.body);
              if (trash) return runtime.trashQueue.consume(message, trash);
              const group = parsePublicationGroupDelivery(message.body);
              if (group) return runtime.publication.consume(message, group);
              logger.error({ component: "publication-queue", outcome: "invalid_delivery" });
              message.ack();
            },
          );
        } finally {
          await dispatchWork;
        }
      };
      if (backup === null) throw new Error("Backup coordinator unavailable.");
      if (backup) {
        if (!(await withBackupSchedule(backup, consume))) throw new Error("Backup in progress.");
      } else await consume();
    },
    async scheduled(controller: unknown, env: CloudflareWorkerEnv) {
      const backup = workerBackup(env);
      if (backup === null) return;
      if (backup) await withBackupSchedule(backup, () => runScheduled(controller, env));
      else await runScheduled(controller, env);
    },
  });
}
