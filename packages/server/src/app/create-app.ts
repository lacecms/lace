import { AuthenticationRequiredError } from "@lacecms/contracts";
import { registerDocsRoutes, registerOpenApiRoute } from "../routes/docs.js";
import { createPublicRoutes } from "../routes/public.js";
import { createReferenceRoutes } from "../routes/references.js";
import { createContentRoutes } from "../routes/content.js";
import { createPublicationScheduleRoutes } from "../routes/publication-schedules.js";
import { createTrashRoutes } from "../routes/trash.js";
import { createTrashGroupRoutes } from "../routes/trash-groups.js";
import { createMediaRoutes } from "../routes/media.js";
import { registerProtocolRoutes } from "../routes/protocol.js";
import { registerHealthRoutes } from "../routes/health.js";
import { createSetupSessionRoutes } from "../routes/setup-session.js";
import { createAccountRoutes } from "../routes/accounts.js";
import { createAdminUserRoutes } from "../routes/admin-users.js";
import { createCredentialRoutes } from "../routes/credentials.js";
import { createAdminPreviewRoutes } from "../routes/admin-preview.js";
import { createPublicationGroupRoutes } from "../routes/publication-groups.js";
import { createAdminBackupRoutes } from "../routes/admin-backup.js";
import { createBuildRoutes } from "../routes/builds.js";
import { createActorContext } from "../composition/actor-context.js";
import { createCapabilities } from "../composition/capabilities.js";
import type { RouteContext } from "../composition/route-context.js";
import type { Actor, LaceAppInput, McpRequestCompletion } from "../composition/input.js";
import { routeSensitiveLimit } from "../security/sensitive-limits.js";
import {
  isMcpSurfacePath,
  isProtocolErrorPath,
  protocolErrorResponse,
} from "../shared/protocol.js";
import { AuthorizationError, errorResponse, noStore, notFound } from "../shared/http.js";
import { isBearerManagementRequest, isReservedImportPath } from "../security/import-routes.js";
import { canContentOperation, mcpToolScope, RateLimitExceededError } from "@lacecms/application";
import type { ContentMutation, ImportTokenMetadata } from "@lacecms/application";
import { contentMutationLogFields } from "../shared/mutation-log.js";
import { withMcpCompletion } from "../shared/mcp-response.js";
import { classifyError, transportError } from "@lacecms/contracts";
import { bodyLimit } from "hono/body-limit";
import { Hono } from "hono";
import { API_V1, v1Routes } from "../routing/v1-routes.js";
import { matchedRoutePolicy } from "../routing/route-matching.js";
import { previewIngress } from "./preview.js";
import { privatePreviewHeaders } from "../preview/handoff.js";
import { supportsPreviewFrame } from "../preview/view-mode.js";
import { previewRoutes } from "../routing/preview-routes.js";
import {
  acceptsImport,
  authenticationChallenge,
  type RoutePolicy,
} from "../routing/route-policy.js";

declare module "hono" {
  interface ContextVariableMap {
    "lace.actor": Actor | undefined;
    "lace.clientAddress": string;
    "lace.requestId": string;
    "lace.routePolicy": RoutePolicy | undefined;
    "lace.sessionId": string | null | undefined;
    "lace.mcpCompletion": McpRequestCompletion | undefined;
    "lace.mcpToolWork": readonly Promise<void>[] | undefined;
    "lace.contentMutation": ContentMutation | undefined;
    "lace.publicationGroup": { readonly modelKey: string; readonly groupId: string } | undefined;
    /** Set only when an import token authenticated the request (ADR 0016). */
    "lace.importToken": ImportTokenMetadata | undefined;
  }
}

/** Creates a portable Hono API app; runtime adapters supply every infrastructure capability. */
export function createLaceApp(input: LaceAppInput) {
  if (!Number.isSafeInteger(input.maxBodyBytes) || input.maxBodyBytes < 1)
    throw new TypeError("maxBodyBytes must be a positive safe integer.");
  const app = new Hono();
  const registerPreviewAuthorization = previewIngress(app, input);
  const actors = createActorContext(input.actors);
  const routeContext: RouteContext = Object.freeze({
    actors,
    capabilities: createCapabilities(input),
  });
  const { actor } = actors;

  app.onError((error, context) => {
    if (
      input.preview &&
      (new URL(context.req.raw.url).host === new URL(input.preview.previewOrigin).host ||
        context.req.path === API_V1 + previewRoutes.admin.authorize.path)
    )
      return errorResponse(classifyError(error), privatePreviewHeaders());
    if (isProtocolErrorPath(context.req.path))
      return protocolErrorResponse("server_error", 503, noStore);
    const currentActor = context.get("lace.actor");
    return errorResponse(
      classifyError(error, {
        includeReferenceDetails:
          currentActor !== undefined && canContentOperation(currentActor, "load"),
      }),
    );
  });

  app.use(async (context, next) => {
    context.set("lace.clientAddress", input.clientAddress?.(context.req.raw) ?? "0.0.0.0");
    context.set("lace.routePolicy", matchedRoutePolicy(context));
    const requestId = input.requestIds.next();
    context.set("lace.requestId", requestId);
    const startedAt = performance.now();
    try {
      await next();
    } finally {
      context.res.headers.set("x-request-id", requestId);
      if (
        context.get("lace.routePolicy")?.noStore === true ||
        context.req.path === API_V1 + v1Routes.backup.status.path ||
        context.req.path === API_V1 + v1Routes.backup.request.path
      )
        context.res.headers.set("cache-control", "no-store");
      const response = context.res;
      const log = () => {
        const actor = context.get("lace.actor");
        const completion = context.get("lace.mcpCompletion");
        const group = context.get("lace.publicationGroup");
        input.logger.log({
          ...(completion === undefined
            ? {}
            : { tool: completion.tool, outcome: completion.outcome }),
          ...contentMutationLogFields(completion?.mutation ?? context.get("lace.contentMutation")),
          ...(group === undefined
            ? {}
            : {
                operation: "submitPublicationGroup",
                modelKey: group.modelKey,
                groupId: group.groupId,
              }),
          ...(actor === undefined ? {} : { actorId: actor.id }),
          durationMs: performance.now() - startedAt,
          method: context.req.method,
          path: context.req.path,
          requestId,
          status: response.status,
        });
      };
      const mcpWork = context.get("lace.mcpToolWork");
      if (
        mcpWork !== undefined &&
        response.body !== null &&
        response.headers.get("content-type")?.startsWith("text/event-stream")
      )
        context.res = withMcpCompletion(response, mcpWork, log);
      else log();
    }
  });

  app.use(async (context, next) => {
    if (!isMcpSurfacePath(context.req.path)) return next();
    if (!input.mcpEnabled) return new Response(null, { status: 404 });
    if (!input.publicBaseUrl) return new Response(null, { status: 503 });
    const canonical = new URL(input.publicBaseUrl);
    const request = context.req.raw;
    const suppliedOrigin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (
      new URL(request.url).host !== canonical.host ||
      (host !== null && host !== canonical.host) ||
      (suppliedOrigin !== null && suppliedOrigin !== canonical.origin)
    )
      return new Response(null, { status: 403 });
    return next();
  });
  const payloadTooLarge = (path: string) =>
    isMcpSurfacePath(path)
      ? protocolErrorResponse("invalid_request", 413)
      : errorResponse(transportError("PAYLOAD_TOO_LARGE"));
  const jsonBodyLimit = bodyLimit({
    maxSize: input.maxBodyBytes,
    onError: (context) => payloadTooLarge(context.req.path),
  });
  app.use((context, next) => {
    const request = context.req.raw;
    const hasBodyHeaders =
      request.headers.has("content-length") || request.headers.has("transfer-encoding");
    if (context.get("lace.routePolicy")?.bodyLimit === "media-upload") return next();
    if (request.headers.get("content-length") === "0" && !request.headers.has("transfer-encoding"))
      return next();
    if (!hasBodyHeaders) {
      return (async () => {
        const reader = request.clone().body?.getReader();
        if (reader === undefined) return next();
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > input.maxBodyBytes) return payloadTooLarge(context.req.path);
        }
        return next();
      })();
    }
    return jsonBodyLimit(context, next);
  });
  // A Bearer credential on a management route is an import token or nothing:
  // it never falls back to the session cookie (ADR 0016). This runs before the
  // rate limiter so upload limits count the import actor.
  app.use(async (context, next) => {
    const request = context.req.raw;
    if (!isBearerManagementRequest(request, context.req.path)) return next();
    // A Bearer credential is not accepted on this route or without an import resolver.
    const auth = context.get("lace.routePolicy")?.auth;
    if (
      input.importActors === undefined ||
      !acceptsImport(auth) ||
      isReservedImportPath(context.req.path)
    )
      throw new AuthorizationError();
    const resolved = await input.importActors.resolve(request);
    // A foreign origin is refused independently of the credential.
    if (resolved === "request-denied") throw new AuthorizationError();
    if (resolved === null) throw new AuthenticationRequiredError(authenticationChallenge(auth));
    context.set("lace.actor", resolved.actor);
    context.set("lace.importToken", resolved.token);
    context.set("lace.sessionId", null);
    return next();
  });
  app.use(async (context, next) => {
    if (context.get("lace.routePolicy")?.auth === "mcp") {
      if (!input.mcp) return new Response(null, { status: 503 });
      let scope: "content:read" | "content:write" | "content:publish" = "content:read";
      if (context.req.method === "POST") {
        try {
          const value: unknown = await context.req.raw.clone().json();
          if (
            typeof value === "object" &&
            value !== null &&
            "method" in value &&
            value.method === "tools/call" &&
            "params" in value &&
            typeof value.params === "object" &&
            value.params !== null &&
            "name" in value.params
          )
            scope = mcpToolScope(value.params.name) ?? scope;
        } catch {
          /* Protocol syntax remains SDK-owned. */
        }
      }
      const resolved = await input.mcp.resolve(context.req.raw, scope);
      if (resolved.response) return resolved.response;
      context.set("lace.actor", resolved.actor);
    }
    const limit = routeSensitiveLimit(
      context.get("lace.routePolicy"),
      context.req.method,
      context.req.path,
    );
    const resolvedActor = limit?.scope === "actor" ? await actor(context) : undefined;
    const decision = await input.rateLimiter.check({
      ...(resolvedActor === undefined ? {} : { actor: resolvedActor }),
      clientAddress: context.get("lace.clientAddress"),
      limit: limit ?? null,
      request: context.req.raw,
      requestId: context.get("lace.requestId") as string,
    });
    const allowed = typeof decision === "boolean" ? decision : decision.allowed;
    if (!allowed) {
      const retryAfterSeconds = typeof decision === "boolean" ? 60 : decision.retryAfterSeconds;
      if (isProtocolErrorPath(context.req.path))
        return protocolErrorResponse("temporarily_unavailable", 429, {
          "retry-after": String(retryAfterSeconds),
          ...noStore,
        });
      // The classifier owns the 429 envelope and its whole-second Retry-After.
      throw new RateLimitExceededError(retryAfterSeconds);
    }
    await next();
  });

  registerProtocolRoutes(app, routeContext);
  registerHealthRoutes(app, routeContext);
  const frameOrigin =
    input.preview && supportsPreviewFrame(input.preview) ? input.preview.previewOrigin : undefined;
  const v1 = new Hono()
    .route("/", createSetupSessionRoutes(routeContext))
    .route("/", createAccountRoutes(routeContext))
    .route("/", createAdminUserRoutes(routeContext))
    .route("/", createCredentialRoutes(routeContext))
    .route("/", createBuildRoutes(routeContext))
    .route("/", createPublicationGroupRoutes(routeContext))
    .route("/", createAdminBackupRoutes(routeContext))
    .route("/", createAdminPreviewRoutes(routeContext, frameOrigin))
    .route("/", createMediaRoutes(routeContext))
    .route("/", createContentRoutes(routeContext))
    .route("/", createPublicationScheduleRoutes(routeContext))
    .route("/", createTrashRoutes(routeContext))
    .route("/", createTrashGroupRoutes(routeContext))
    .route("/", createReferenceRoutes(routeContext))
    .route("/", createPublicRoutes(routeContext));
  registerOpenApiRoute(v1, app, routeContext);
  const appWithV1 = app.route(API_V1, v1);
  registerPreviewAuthorization();
  registerDocsRoutes(app, routeContext);

  app.notFound(async (context) => {
    if (
      input.adminAssets !== undefined &&
      !context.req.path.startsWith("/api/") &&
      context.req.path !== "/health/live" &&
      context.req.path !== "/health/ready"
    ) {
      const response = await input.adminAssets.fetch(context.req.raw);
      if (
        input.preview &&
        context.req.path.startsWith("/admin/") &&
        response.headers.get("content-type")?.startsWith("text/html")
      ) {
        const headers = new Headers(response.headers);
        headers.append(
          "content-security-policy",
          `frame-src ${input.preview.previewOrigin}; frame-ancestors 'none'`,
        );
        return new Response(response.body, { status: response.status, headers });
      }
      return response;
    }
    return notFound();
  });

  return appWithV1;
}
