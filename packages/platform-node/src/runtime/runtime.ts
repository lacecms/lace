import {
  MEDIA_DELETE_REQUESTED,
  RuntimeConfigurationError,
  SITE_BUILD_REQUESTED,
  createOutboxDispatchers,
  deliverPublicationSchedule,
  PreviewPackages,
  maintainPreviewDelivery,
  reconcileMediaThumbnails,
  EntryTrashGroupUseCases,
  TrashMaintenance,
} from "@lacecms/application";
import { createNodeOAuthPersistence } from "../security/oauth.js";
import { engineVersion } from "./release-version.js";
import { NODE_LIST_QUERY_LIMITS } from "@lacecms/content";
import type {
  ContentUseCases,
  ScheduleProgress,
  MediaUseCases,
  Cache,
  Clock,
  IdGenerator,
  ObjectStorage,
  PreviewBlobStorage,
  ImageInspector,
  SiteBuildTrigger,
  MediaThumbnails,
  ThumbnailGenerator,
  ThumbnailStorage,
} from "@lacecms/application";
import { normalizeTrashRetentionPolicy } from "@lacecms/config";
import type {
  ContentModelDefinition,
  NormalizedConfig,
  TrashRetentionPolicy,
} from "@lacecms/config";
import { resolveNodeClientAddress, trustedProxyPolicy } from "./client-address.js";
import {
  TrustedClientAddresses,
  createBetterAuthBoundary,
  createImportActorResolver,
  createPreviewAccess,
} from "@lacecms/auth";
// Load the auth graph before the SDK: their shared Zod ESM initialization
// otherwise runs after SDK schemas in a combined esbuild bundle.
import { createMcpContentHandler } from "@lacecms/mcp";
import {
  appliedMigrationQuery,
  betterAuthSchema,
  checkedInMigrations,
  IDEMPOTENCY_PURGE_LIMIT,
} from "@lacecms/db";
import { unixMilliseconds } from "@lacecms/domain";
import {
  composeLaceServices,
  contentModelResolver,
  createEmailSender,
  createLaceApp,
  jsonRequestLogger,
  parseBuildSiteIdentity,
  reservedPreviewHostname,
  parseRuntimeFeatureFlags,
  parseEmailSettings,
  type EmailSettings,
  type EmailSettingsResult,
  type ActorResolver,
  type BuiltAdminResponder,
  type LaceAppInput,
  type ReadinessProbe,
  type RequestIdGenerator,
  type RequestRateLimiter,
  type ServerLogger,
} from "@lacecms/server";
import { ulid } from "ulid";
import { NodeContentRepository } from "@lacecms/db/node";
import { NodeFixedWindowRateLimiter, NodeSecurityService } from "../security/service.js";
import { openNodeDatabase, type NodeDatabase } from "../database/connection.js";
import { NodeSharpImageInspector } from "../media/image-inspector.js";
import { NodeMinioObjectStorage, type NodeMinioSettings } from "../media/minio-storage.js";
import { NodePreviewBlobStorage } from "../media/preview-s3.js";
import { NodeSharpThumbnailGenerator } from "../media/thumbnail-sharp.js";
import { NodeThumbnailStorage } from "../media/thumbnail-s3.js";
import { monitoredBackupStorage } from "../media/backup-s3.js";
import type { NodeMediaDeletionDispatcher } from "../media/media-deletion-dispatcher.js";
import type { NodeSiteBuildDispatcher } from "../builds/site-build-dispatcher.js";
import {
  NodeBuilderSiteBuildTrigger,
  type NodeBuilderTriggerSettings,
} from "../builds/builder-trigger.js";
import { createSmtpEmailSender } from "./smtp-email.js";
import { publicationMaintenance } from "./publication-maintenance.js";
import { composeNodePreview } from "./preview.js";
import { parseNodePreviewSettings, type NodePreviewSettings } from "./preview-settings.js";
import type { EmailSender } from "@lacecms/application";

export type NodeEnvironment = Readonly<Record<string, string | undefined>>;

export interface NodeEnvironmentIssue {
  readonly reason: string;
  readonly variable: string;
}

/** Startup failures name variables but intentionally never repeat their values. */
export class NodeEnvironmentError extends RuntimeConfigurationError {
  public constructor(readonly issues: readonly NodeEnvironmentIssue[]) {
    super(`Invalid Node environment: ${issues.map((issue) => issue.variable).join(", ")}.`);
    this.name = "NodeEnvironmentError";
  }
}

export interface NodeRuntimeSettings {
  readonly scheduleProcessingEnabled?: boolean;
  readonly scheduleIntakeEnabled?: boolean;
  readonly apiDocsEnabled?: boolean;
  readonly mcpEnabled?: boolean;
  readonly buildSite?: LaceAppInput["buildSite"];
  readonly trustedProxyCidrs?: readonly string[];
  readonly authSecret: string;
  readonly adminDevOrigin?: URL;
  readonly databasePath: string;
  /** Absent means the `none` provider. */
  readonly email?: EmailSettings;
  readonly host: string;
  readonly minio: NodeMinioSettings;
  readonly port: number;
  readonly publicBaseUrl: URL;
  readonly siteDevOrigin?: URL;
  readonly builder?: Pick<NodeBuilderTriggerSettings, "baseUrl" | "secret">;
  readonly preview?: NodePreviewSettings;
  readonly previewRequested?: boolean;
  readonly reservedPreviewHostname?: string;
}

function requiredString(
  environment: NodeEnvironment,
  variable: string,
  issues: NodeEnvironmentIssue[],
): string | undefined {
  const value = environment[variable];
  if (value === undefined || value.trim().length === 0) {
    issues.push({ reason: "missing", variable });
    return undefined;
  }
  return value;
}

function absoluteHttpUrl(
  value: string | undefined,
  variable: string,
  issues: NodeEnvironmentIssue[],
  options: { readonly originOnly: boolean },
): URL | undefined {
  if (value === undefined) return undefined;
  try {
    const parsed = new URL(value);
    const canonicalPath = parsed.pathname === "/" || parsed.pathname.endsWith("/");
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0 ||
      !canonicalPath ||
      parsed.pathname.includes("//") ||
      (options.originOnly && parsed.pathname !== "/")
    ) {
      issues.push({ reason: "invalid", variable });
      return undefined;
    }
    return parsed;
  } catch {
    issues.push({ reason: "invalid", variable });
    return undefined;
  }
}

function validBucket(value: string): boolean {
  return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(value) && !value.includes("..");
}

function positiveInteger(
  value: string | undefined,
  variable: string,
  issues: NodeEnvironmentIssue[],
): number | undefined {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 60_000) {
    issues.push({ reason: "invalid", variable });
    return undefined;
  }
  return parsed;
}

/** Node email rules, shared by the runtime and doctor; production follows `NODE_ENV`. */
export function parseNodeEmailSettings(environment: NodeEnvironment): EmailSettingsResult {
  return parseEmailSettings(environment, {
    production: environment.NODE_ENV === "production",
    runtime: "node",
  });
}

/** Parses all runtime settings once, without exposing supplied environment values in errors. */
export function parseNodeRuntimeSettings(environment: NodeEnvironment): NodeRuntimeSettings {
  const issues: NodeEnvironmentIssue[] = [];
  const features = parseRuntimeFeatureFlags(environment);
  issues.push(...features.issues);
  const email = parseNodeEmailSettings(environment);
  issues.push(...email.issues);
  const configuredProxies = environment.LACE_TRUSTED_PROXY_CIDRS?.trim();
  const trustedProxyCidrs = configuredProxies
    ? configuredProxies.split(",").map((item) => item.trim())
    : [];
  try {
    trustedProxyPolicy(trustedProxyCidrs);
  } catch {
    issues.push({ reason: "invalid", variable: "LACE_TRUSTED_PROXY_CIDRS" });
  }
  const buildSite = parseBuildSiteIdentity(environment);
  const databasePath = requiredString(environment, "LACE_DATABASE_PATH", issues);
  const authSecret = requiredString(environment, "LACE_AUTH_SECRET", issues);
  const publicBaseUrl = absoluteHttpUrl(
    requiredString(environment, "LACE_PUBLIC_BASE_URL", issues),
    "LACE_PUBLIC_BASE_URL",
    issues,
    { originOnly: false },
  );
  const host = environment.LACE_HOST ?? "127.0.0.1";
  if (host.trim().length === 0 || /\s/u.test(host))
    issues.push({ reason: "invalid", variable: "LACE_HOST" });
  const rawPort = environment.LACE_PORT ?? "3000";
  const port = Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    issues.push({ reason: "invalid", variable: "LACE_PORT" });
  }
  const adminDevOrigin = absoluteHttpUrl(
    environment.LACE_ADMIN_DEV_ORIGIN,
    "LACE_ADMIN_DEV_ORIGIN",
    issues,
    { originOnly: true },
  );
  const siteDevOrigin = absoluteHttpUrl(
    environment.LACE_SITE_DEV_ORIGIN,
    "LACE_SITE_DEV_ORIGIN",
    issues,
    { originOnly: true },
  );
  const builderUrl = absoluteHttpUrl(environment.LACE_BUILDER_URL, "LACE_BUILDER_URL", issues, {
    originOnly: true,
  });
  const builderSecret = environment.LACE_BUILDER_SECRET;
  if (builderUrl !== undefined && (builderSecret === undefined || builderSecret.length < 32))
    issues.push({ reason: "invalid", variable: "LACE_BUILDER_SECRET" });
  if (builderUrl === undefined && builderSecret !== undefined)
    issues.push({ reason: "invalid", variable: "LACE_BUILDER_URL" });
  const minioAccessKeyId = requiredString(environment, "LACE_MINIO_ACCESS_KEY", issues);
  const minioBucket = requiredString(environment, "LACE_MINIO_BUCKET", issues);
  if (minioBucket !== undefined && !validBucket(minioBucket)) {
    issues.push({ reason: "invalid", variable: "LACE_MINIO_BUCKET" });
  }
  const minioEndpoint = absoluteHttpUrl(
    requiredString(environment, "LACE_MINIO_ENDPOINT", issues),
    "LACE_MINIO_ENDPOINT",
    issues,
    { originOnly: true },
  );
  const minioRegion = requiredString(environment, "LACE_MINIO_REGION", issues);
  if (minioRegion !== undefined && /\s/u.test(minioRegion)) {
    issues.push({ reason: "invalid", variable: "LACE_MINIO_REGION" });
  }
  const minioSecretAccessKey = requiredString(environment, "LACE_MINIO_SECRET_KEY", issues);
  const minioTimeoutMs = positiveInteger(
    requiredString(environment, "LACE_MINIO_TIMEOUT_MS", issues),
    "LACE_MINIO_TIMEOUT_MS",
    issues,
  );
  if (
    issues.length > 0 ||
    authSecret === undefined ||
    databasePath === undefined ||
    publicBaseUrl === undefined ||
    minioAccessKeyId === undefined ||
    minioBucket === undefined ||
    minioEndpoint === undefined ||
    minioRegion === undefined ||
    minioSecretAccessKey === undefined ||
    minioTimeoutMs === undefined ||
    email.settings === undefined
  ) {
    throw new NodeEnvironmentError(Object.freeze(issues));
  }
  const preview = parseNodePreviewSettings(environment, publicBaseUrl);
  const reserved = reservedPreviewHostname(
    environment.LACE_PREVIEW_ORIGIN,
    publicBaseUrl,
    environment.LACE_BUILD_SITE_URL,
  );
  return Object.freeze({
    ...features.flags,
    buildSite,
    trustedProxyCidrs,
    ...(adminDevOrigin === undefined ? {} : { adminDevOrigin }),
    authSecret,
    databasePath,
    email: email.settings,
    host,
    minio: {
      accessKeyId: minioAccessKeyId,
      bucket: minioBucket,
      endpoint: minioEndpoint,
      publicBaseUrl,
      region: minioRegion,
      secretAccessKey: minioSecretAccessKey,
      timeoutMs: minioTimeoutMs,
    },
    port,
    publicBaseUrl,
    ...(preview === undefined ? {} : { preview }),
    previewRequested: environment.LACE_PREVIEW_ENABLED === "true",
    ...(reserved && { reservedPreviewHostname: reserved }),
    ...(siteDevOrigin === undefined ? {} : { siteDevOrigin }),
    ...(builderUrl === undefined || builderSecret === undefined
      ? {}
      : { builder: { baseUrl: builderUrl, secret: builderSecret } }),
  });
}

export class NoopNodeCache implements Cache {
  public async delete(_key: string): Promise<void> {}

  public async get<Value>(_key: string): Promise<Value | null> {
    return null;
  }

  public async set<Value>(_key: string, _value: Value): Promise<void> {}
}

export class NodeInfrastructureUnavailableError extends RuntimeConfigurationError {
  public constructor() {
    super("Infrastructure capability is unavailable.");
    this.name = "NodeInfrastructureUnavailableError";
  }
}

/** Fails closed until the later object-storage adapter replaces this placeholder. */
export class NodePlaceholderObjectStorage implements ObjectStorage {
  public constructor(private readonly publicBaseUrl: URL) {}

  public async createReadUrl(key: string): Promise<string> {
    return new URL(`api/v1/public/media/${encodeURIComponent(key)}`, this.publicBaseUrl).href;
  }

  public async delete(_key: string): Promise<void> {
    throw new NodeInfrastructureUnavailableError();
  }

  public async get(): Promise<never> {
    throw new NodeInfrastructureUnavailableError();
  }

  public async put(): Promise<never> {
    throw new NodeInfrastructureUnavailableError();
  }
}

export class NoopNodeBuildTrigger implements SiteBuildTrigger {
  public async trigger(): Promise<{
    readonly status: "failed";
    readonly reason: "trigger_unavailable";
  }> {
    return { status: "failed", reason: "trigger_unavailable" };
  }
}

export class SystemNodeClock implements Clock {
  public now() {
    return unixMilliseconds(Date.now());
  }
}

export class UlidGenerator implements IdGenerator {
  public next(): string {
    return ulid();
  }
}

export class NodeSqliteReadiness implements ReadinessProbe {
  public constructor(private readonly connection: NodeDatabase["connection"]) {}

  public async isReady(): Promise<boolean> {
    try {
      const installed = this.connection.prepare(appliedMigrationQuery).all() as {
        created_at: number;
      }[];
      const versions = new Set(installed.map((row) => row.created_at));
      return checkedInMigrations.every((migration) => versions.has(migration.createdAt));
    } catch {
      return false;
    }
  }
}

export const anonymousActorResolver: ActorResolver = Object.freeze({
  resolve: async (): Promise<null> => null,
});

export const defaultNodeRequestIds: RequestIdGenerator = Object.freeze({ next: () => ulid() });
export const defaultNodeRateLimiter: RequestRateLimiter = Object.freeze({
  check: async () => true,
});

export const defaultNodeLogger: ServerLogger = jsonRequestLogger;

/** Operational failures are one JSON line on standard error. */
const nodeOperationalLogger = Object.freeze({
  info: (entry: Readonly<Record<string, string>>) => console.info(JSON.stringify(entry)),
  error: (entry: Readonly<Record<string, string>>) => console.error(JSON.stringify(entry)),
});

export interface CreateNodeRuntimeInput {
  readonly backupCoordinator?: import("@lacecms/application").BackupCoordinator;
  readonly defer?: (task: Promise<unknown>) => void;
  readonly onUncertainWrite?: () => void;
  /** Internal preview delivery fixtures can supply a viewer without admission. */
  readonly previewOrigin?: URL;
  readonly previewBlobs?: PreviewBlobStorage;
  readonly previewExecutor?: Pick<import("@lacecms/application").PreviewRunner, "stop">;
  readonly adminAssets?: BuiltAdminResponder;
  readonly actors?: ActorResolver;
  readonly auth?: {
    readonly actors: ActorResolver;
    readonly mcp?: import("@lacecms/auth").McpOAuthHttpBoundary;
    fetch(request: Request): Promise<Response>;
  };
  readonly config: NormalizedConfig<readonly ContentModelDefinition[]>;
  readonly clock?: Clock;
  readonly environment?: LaceAppInput["environment"];
  readonly logger?: ServerLogger;
  readonly maxBodyBytes?: number;
  readonly imageInspector?: ImageInspector;
  readonly thumbnailGenerator?: ThumbnailGenerator;
  readonly thumbnailStorage?: ThumbnailStorage;
  readonly rateLimiter?: RequestRateLimiter;
  readonly requestIds?: RequestIdGenerator;
  readonly settings: NodeRuntimeSettings;
  readonly storage?: ObjectStorage;
  readonly buildTrigger?: SiteBuildTrigger;
  /** Overrides the sender composed from `settings.email`. */
  readonly email?: EmailSender;
}

/** Composes the configured provider; SMTP is the only Node-specific one. */
export function createNodeEmailSender(settings: EmailSettings = { provider: "none" }): EmailSender {
  return createEmailSender(settings, {
    runtimeSender: (configured) => {
      if (configured.provider !== "smtp")
        throw new Error(`Email provider ${configured.provider} is unavailable on Node.`);
      return createSmtpEmailSender({
        from: configured.from,
        settings: configured.smtp,
        timeoutMs: configured.timeoutMs,
      });
    },
  });
}

export interface NodeRuntime {
  readonly trash: TrashRetentionPolicy;
  readonly trashGroups: EntryTrashGroupUseCases;
  readonly advanceTrashGroups: () => Promise<void>;
  readonly maintainTrash: () => Promise<void>;
  readonly maintainOAuth: () => Promise<void>;
  /** Purges one bounded batch of expired idempotency records. */
  readonly maintainOperations: () => Promise<void>;
  readonly pollPublicationSchedule: (signal?: AbortSignal) => Promise<ScheduleProgress>;
  readonly advancePublicationGroups: () => Promise<void>;
  readonly maintainThumbnails: () => Promise<void>;
  readonly setRequestPeer: (request: Request, peer: string | undefined, target?: string) => void;
  readonly previewPackages?: PreviewPackages;
  /** Internal composition for the later admin preview surface and checkpoint acceptance. */
  readonly createPreview?: ReturnType<typeof composeNodePreview>["create"];
  readonly app: ReturnType<typeof createLaceApp>;
  readonly cache: Cache;
  readonly close: () => void;
  readonly content: ContentUseCases;
  readonly media: MediaUseCases;
  readonly thumbnails?: MediaThumbnails;
  readonly database: NodeDatabase;
  readonly deletionDispatcher: NodeMediaDeletionDispatcher;
  readonly buildDispatcher: NodeSiteBuildDispatcher;
  readonly readiness: ReadinessProbe;
  readonly repository: NodeContentRepository;
  readonly security: NodeSecurityService;
  readonly storage: ObjectStorage;
  readonly verifyStorage: () => Promise<void>;
}

function hasStartupStorageCheck(
  storage: ObjectStorage,
): storage is ObjectStorage & { readonly assertReady: () => Promise<void> } {
  return "assertReady" in storage && typeof storage.assertReady === "function";
}

/** Creates the SQLite-backed Node composition without importing Node code into portable packages. */
export function createNodeRuntime(input: CreateNodeRuntimeInput): NodeRuntime {
  const clock = input.clock ?? new SystemNodeClock();
  const trash = normalizeTrashRetentionPolicy(input.config.runtime.trash, clock.now());
  const clients = new TrustedClientAddresses();
  const requestTargets = new WeakMap<Request, string>();
  const trusted = trustedProxyPolicy(input.settings.trustedProxyCidrs);
  const database = openNodeDatabase(input.settings.databasePath);
  try {
    const installed = database.connection.prepare(appliedMigrationQuery).all() as {
      created_at: number;
    }[];
    const versions = new Set(installed.map((row) => row.created_at));
    const pending = checkedInMigrations.filter((migration) => !versions.has(migration.createdAt));
    if (pending.length > 0)
      console.error(
        `Database schema is outdated. Run lace db migrate; pending: ${pending.map((item) => item.name).join(", ")}.`,
      );
  } catch {
    console.error("Database schema is outdated. Run lace db migrate.");
  }
  const ids = new UlidGenerator();
  const repository = new NodeContentRepository(
    database.connection,
    contentModelResolver(input.config),
    {
      nextId: () => ids.next(),
      resolveTrashModel: (key) => input.config.runtime.content.find((model) => model.key === key),
    },
  );
  const trashMaintenance = new TrashMaintenance({
    clock,
    expiry: repository,
    groups: repository.trashGroups.worker,
    retention: trash,
    logger: nodeOperationalLogger,
  });
  const security = new NodeSecurityService(database.connection, () => clock.now());
  const sensitiveLimiter = new NodeFixedWindowRateLimiter(
    database.connection,
    input.settings.authSecret,
  );
  const cache = new NoopNodeCache();
  const monitored =
    input.onUncertainWrite && monitoredBackupStorage(input.settings.minio, input.onUncertainWrite);
  const storage = input.storage ?? new NodeMinioObjectStorage(input.settings.minio, monitored);
  const thumbnailStorage =
    input.thumbnailStorage ??
    (input.storage === undefined
      ? new NodeThumbnailStorage(input.settings.minio, monitored)
      : undefined);
  const buildTrigger =
    input.buildTrigger ??
    (input.settings.builder === undefined
      ? new NoopNodeBuildTrigger()
      : new NodeBuilderSiteBuildTrigger(input.settings.builder));
  const dispatchers = createOutboxDispatchers({
    mediaDeletion: {
      clock,
      logger: {
        error: (entry) => nodeOperationalLogger.error({ component: "media-deletion", ...entry }),
      },
      storage,
      ...(thumbnailStorage && { thumbnails: thumbnailStorage }),
      work: repository,
    },
    siteBuild: {
      clock,
      logger: {
        error: (entry) => nodeOperationalLogger.error({ component: "site-build", ...entry }),
      },
      trigger: buildTrigger,
      work: repository,
    },
  });
  const readiness = new NodeSqliteReadiness(database.connection);
  const mcpEnabled = input.settings.mcpEnabled ?? false;
  const oauth = createNodeOAuthPersistence(database.connection);
  const production = process.env.NODE_ENV === "production";
  const auth =
    input.auth ??
    createBetterAuthBoundary({
      clientAddress: (request) => clients.get(request),
      database: database.drizzle,
      origin: input.settings.publicBaseUrl,
      production,
      schema: betterAuthSchema,
      secret: input.settings.authSecret,
      ...(mcpEnabled ? { oauth: { persistence: oauth } } : {}),
    });
  const services = composeLaceServices({
    scheduleIntakeEnabled: () =>
      Boolean(input.settings.scheduleProcessingEnabled && input.settings.scheduleIntakeEnabled),
    auth: {
      boundary: auth,
      ...(input.actors === undefined ? {} : { actors: input.actors }),
      importActors: createImportActorResolver({
        origin: input.settings.publicBaseUrl,
        production,
        security,
      }),
    },
    clock,
    config: input.config,
    email: input.email ?? createNodeEmailSender(input.settings.email),
    http: {
      ...(input.adminAssets === undefined ? {} : { adminAssets: input.adminAssets }),
      ...(input.backupCoordinator === undefined
        ? {}
        : { backupCoordinator: input.backupCoordinator }),
      buildSite: input.settings.buildSite ?? null,
      environment: input.environment ?? { engineVersion, openApiTitle: "Lace API" },
      flags: { apiDocsEnabled: input.settings.apiDocsEnabled ?? false, mcpEnabled },
      maxBodyBytes: input.maxBodyBytes ?? 1_048_576,
      publicBaseUrl: input.settings.publicBaseUrl,
      readiness,
      requestIds: input.requestIds ?? defaultNodeRequestIds,
      requestLogger: input.logger ?? defaultNodeLogger,
    },
    ids,
    imageInspector: input.imageInspector ?? new NodeSharpImageInspector(),
    limits: {
      clientAddress: (request) => clients.get(request),
      ...(input.rateLimiter === undefined ? {} : { requests: input.rateLimiter }),
      sensitive: sensitiveLimiter,
    },
    listQueryLimits: NODE_LIST_QUERY_LIMITS,
    logger: nodeOperationalLogger,
    mcp: {
      connections: oauth,
      createHandler: (content) => createMcpContentHandler({ content, version: engineVersion }),
    },
    repository,
    security,
    storage,
    ...(thumbnailStorage && {
      thumbnails: {
        storage: thumbnailStorage,
        generator: input.thumbnailGenerator ?? new NodeSharpThumbnailGenerator(),
      },
    }),
  });
  const previewOrigin = input.previewOrigin ?? input.settings.preview?.origin;
  const previewBlobs =
    previewOrigin &&
    (input.previewBlobs ?? new NodePreviewBlobStorage(input.settings.minio, monitored));
  const previewPackages =
    previewBlobs && new PreviewPackages(previewBlobs, repository.preview, clock);
  const nodePreview =
    input.settings.preview &&
    previewBlobs &&
    previewPackages &&
    composeNodePreview({
      config: input.config,
      clock,
      idGenerator: ids,
      repository,
      media: services.media,
      settings: input.settings.preview,
      blobs: previewBlobs,
      packages: previewPackages,
      log: (generationId) =>
        nodeOperationalLogger.error({
          component: "preview",
          generationId,
          reason: "PREVIEW_PROVIDER_UNAVAILABLE",
        }),
    });
  const trashGroups = new EntryTrashGroupUseCases(clock, repository.trashGroups);
  const app = createLaceApp({
    ...services.appInput,
    publicationGroups: repository.publicationGroups,
    trashGroups,
    ...(input.defer && { defer: input.defer }),
    ...(input.settings.reservedPreviewHostname && {
      reservedPreviewHostname: input.settings.reservedPreviewHostname,
    }),
    ...(previewOrigin && {
      previewArtifacts: previewPackages!,
      previewRawPath: (request) => requestTargets.get(request)?.split("?", 1)[0],
      preview: createPreviewAccess({
        admin: input.settings.publicBaseUrl,
        preview: previewOrigin,
        clock,
        secret: input.settings.authSecret,
        actors: auth.actors,
        persistence: repository.preview.access,
      }),
    }),
    ...(nodePreview && { previewRunner: nodePreview.transport }),
    ...((nodePreview || input.settings.previewRequested) && {
      adminPreview:
        nodePreview && previewOrigin
          ? { origin: previewOrigin.origin, create: nodePreview.create, status: nodePreview.status }
          : ("configuration-required" as const),
    }),
  });
  const { content, media } = services;
  let nextPreviewMaintenance = 0;
  let nextThumbnailSweep = 0;
  let nextTrashCleanup = 0;
  return Object.freeze({
    trash,
    trashGroups,
    advanceTrashGroups: () => trashMaintenance.advanceDueGroup(),
    maintainTrash: async () => {
      const now = clock.now();
      if (now < nextTrashCleanup) return;
      nextTrashCleanup = now + 60_000;
      await trashMaintenance.cleanup(2);
    },
    setRequestPeer: (request: Request, peer: string | undefined, target?: string) => {
      clients.set(request, resolveNodeClientAddress(request, peer, trusted));
      if (previewPackages && target !== undefined) requestTargets.set(request, target);
    },
    ...(previewPackages && { previewPackages }),
    ...(nodePreview && { createPreview: nodePreview.create }),
    app,
    cache,
    close: () => database.connection.close(),
    content,
    database,
    deletionDispatcher: dispatchers[MEDIA_DELETE_REQUESTED],
    buildDispatcher: dispatchers[SITE_BUILD_REQUESTED],
    media,
    ...(services.thumbnails && { thumbnails: services.thumbnails }),
    readiness,
    repository,
    security,
    storage,
    async pollPublicationSchedule(signal?: AbortSignal): Promise<ScheduleProgress> {
      if (!input.settings.scheduleProcessingEnabled || signal?.aborted) return "skipped";
      const schedules = repository.publicationSchedules;
      const [id] = await schedules.candidates("processing", clock.now(), 1);
      if (!id || signal?.aborted) return "skipped";
      try {
        return await deliverPublicationSchedule(
          schedules,
          id,
          content,
          clock,
          nodeOperationalLogger,
        );
      } catch (error) {
        input.onUncertainWrite?.();
        throw error;
      }
    },
    advancePublicationGroups: publicationMaintenance(repository.publicationGroups, content, clock),
    maintainOAuth: () => oauth.cleanup(Number(clock.now()), 20),
    maintainThumbnails: async () => {
      const now = clock.now();
      if (!thumbnailStorage || now < nextThumbnailSweep) return;
      nextThumbnailSweep = now + 60_000;
      try {
        const failures = await reconcileMediaThumbnails({
          media: repository,
          objects: storage,
          storage: thumbnailStorage,
        });
        if (failures === 0) return;
      } catch {
        // Log only the sanitized operational failure.
      }
      nodeOperationalLogger.error({ component: "media-thumbnails", reason: "cleanup_failed" });
    },
    maintainOperations: async () => {
      const now = clock.now();
      await repository.purgeExpiredIdempotencyRecords(now, IDEMPOTENCY_PURGE_LIMIT);
      if (!previewBlobs || now < nextPreviewMaintenance) return;
      nextPreviewMaintenance = now + 60_000;
      const failures = await maintainPreviewDelivery({
        repository: repository.preview,
        clock,
        blobs: previewBlobs,
        cleanupGraceMs: input.settings.minio.timeoutMs,
        runner: input.previewExecutor ??
          nodePreview?.builder ?? { stop: async () => "unconfirmed" },
        purgeExpiredAccess: (at, limit) => repository.preview.access.purgeExpiredAccess(at, limit),
      });
      if (failures > 0)
        nodeOperationalLogger.error({ component: "preview", reason: "cleanup_failed" });
    },
    verifyStorage: () =>
      hasStartupStorageCheck(storage) ? storage.assertReady() : Promise.resolve(),
  });
}

export function nodePublicMediaUrl(settings: NodeRuntimeSettings, key: string): string {
  return new URL(`api/v1/public/media/${encodeURIComponent(key)}`, settings.publicBaseUrl).href;
}
