import {
  backupReceiptSchema,
  backupStartRequestSchema,
  backupStatusSchema,
  errorEnvelopeSchema,
  idempotencyKeySchema,
  toIsoTimestamp,
  transportError,
} from "@lacecms/contracts";
import type { BackupRun } from "@lacecms/application";
import { Hono } from "hono";
import { resolver } from "hono-openapi";
import type { RouteContext } from "../composition/route-context.js";
import { v1Routes } from "../routing/v1-routes.js";
import { errorResponse, invalid, noStore, response } from "../shared/http.js";
import {
  authenticationFailure,
  authorizationFailure,
  conflictFailure,
  describePolicy,
  openApiParameterSchema,
  validate,
  validationFailure,
} from "../shared/openapi.js";
import { optionalIdempotencyKey } from "../shared/request.js";

const { status, request } = v1Routes.backup;

function runDto(run: BackupRun | null) {
  if (run === null) return null;
  return {
    id: run.id,
    phase: run.phase,
    acceptedAt: toIsoTimestamp(run.acceptedAt),
    ...("startedAt" in run && { startedAt: toIsoTimestamp(run.startedAt) }),
    ...("capturedAt" in run &&
      run.capturedAt !== undefined && {
        capturedAt: toIsoTimestamp(run.capturedAt),
      }),
    ...("finishedAt" in run && { finishedAt: toIsoTimestamp(run.finishedAt) }),
    ...("reason" in run && run.reason !== undefined && { reason: run.reason }),
    ...("recoveryRequired" in run && { recoveryRequired: run.recoveryRequired }),
  };
}

export function createAdminBackupRoutes({ actors, capabilities: { backup } }: RouteContext) {
  const errors = { ...authenticationFailure(), ...authorizationFailure() };
  return new Hono()
    .on(
      status.method,
      status.path,
      describePolicy(status, {
        summary: "Read the latest managed backup status",
        tags: ["admin"],
        responses: {
          ...errors,
          200: {
            content: { "application/json": { schema: resolver(backupStatusSchema) } },
            description: "Backup availability and latest confirmed run",
          },
        },
      }),
      async (context) => {
        const state = await backup.status(await actors.actor(context));
        return response(
          backupStatusSchema,
          { ...state, latestRun: runDto(state.latestRun) },
          200,
          noStore,
        );
      },
    )
    .on(
      request.method,
      request.path,
      describePolicy(request, {
        summary: "Request a managed backup",
        tags: ["admin"],
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: true,
            schema: openApiParameterSchema(idempotencyKeySchema, { errorMode: "ignore" }),
          },
        ],
        responses: {
          ...errors,
          ...validationFailure(),
          ...conflictFailure("Backup or recovery active, stale observed state, or key conflict"),
          202: {
            content: { "application/json": { schema: resolver(backupReceiptSchema) } },
            description: "Durably accepted backup request or replay of the latest request",
          },
          503: {
            content: { "application/json": { schema: resolver(errorEnvelopeSchema) } },
            description: "Backup runner unavailable",
          },
        },
      }),
      actors.authenticate,
      validate("json", backupStartRequestSchema),
      async (context) => {
        const actor = await actors.actor(context);
        const key = optionalIdempotencyKey(context.req.raw);
        if (key === undefined) invalid("Idempotency-Key is required.");
        const result = await backup.request(actor, key, context.req.valid("json"));
        return result.kind === "accepted"
          ? response(backupReceiptSchema, result.receipt, 202, noStore)
          : errorResponse(transportError(result.code), noStore);
      },
    );
}
