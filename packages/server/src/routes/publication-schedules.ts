import type { ManageAppointment } from "@lacecms/application";
import type { Actor } from "../composition/input.js";
import {
  publicationSchedulePutSchema,
  publicationScheduleCancelSchema,
  idempotencyKeySchema,
  transportError,
  errorEnvelopeSchema,
  publicationScheduleSchema,
  publicationSchedulePageSchema,
  publicationScheduleQuerySchema,
  toPublicationScheduleDto,
  toIsoTimestamp,
} from "@lacecms/contracts";
import { Hono } from "hono";
import { resolver } from "hono-openapi";
import type { RouteContext } from "../composition/route-context.js";
import { v1Routes } from "../routing/v1-routes.js";
import { response, notFound, invalid, errorResponse } from "../shared/http.js";
import {
  conflictFailure,
  openApiParameterSchema,
  authenticationFailure,
  authorizationFailure,
  describePolicy,
  notFoundFailure,
  validate,
  validationFailure,
} from "../shared/openapi.js";
import {
  revision,
  optionalIdempotencyKey,
  requireJsonSyntax,
  cursorPageInput,
  entryIdParams,
  strictQuery,
} from "../shared/request.js";

const routes = v1Routes.schedules;
const errors = { ...authenticationFailure(), ...authorizationFailure(), ...validationFailure() };
const entryResponses = {
  ...errors,
  ...notFoundFailure(),
  200: {
    description: "Committed entry schedule or latest outcome and intake availability",
    content: { "application/json": { schema: resolver(publicationScheduleSchema) } },
  },
};
const keyHeader = {
  name: "Idempotency-Key",
  in: "header",
  required: true,
  description: "Reuse only for the same operation and inputs on this entry by this publisher.",
  schema: openApiParameterSchema(idempotencyKeySchema, { errorMode: "ignore" }),
} as const;
const mutationResponses = {
  ...entryResponses,
  ...conflictFailure("Stale schedule or draft, or conflicting command key"),
};
function requestKey(request: Request) {
  return (
    optionalIdempotencyKey(request) ?? invalid("Idempotency-Key is required.", "/idempotency-key")
  );
}

export function createPublicationScheduleRoutes({ actors, capabilities }: RouteContext) {
  async function manage(actor: Actor, input: ManageAppointment) {
    const { reads, commands } = capabilities.schedules();
    const result = await commands.manage(actor, input);
    switch (result.kind) {
      case "missing":
        return notFound();
      case "forbidden":
        return errorResponse(transportError("AUTHORIZATION_DENIED"));
      case "conflict":
        return errorResponse(transportError("CONFLICT"));
      case "unavailable":
        return errorResponse(transportError("PUBLICATION_SCHEDULE_UNAVAILABLE"));
      case "invalid": {
        if (result.reason === "input") {
          if (input.operation === "schedule" && !input.acknowledgeLatest)
            return invalid("Confirm publication of the latest saved draft.", "/acknowledgeLatest");
          return invalid("Choose a future publication time.", "/requestedAt");
        }
        const message = {
          invalid_draft: "The saved draft cannot be published.",
          route_conflict: "The route is unavailable.",
          dependency_unavailable: "A publication dependency is unavailable.",
        };
        return invalid(message[result.reason]);
      }
      case "accepted": {
        const scheduler = await capabilities.content.describeActor({
          actor,
          actorId: result.schedule.schedulerId as Actor["id"],
        });
        const { now, intakeEnabled } = reads.availability();
        return response(publicationScheduleSchema, {
          now: toIsoTimestamp(now),
          intakeEnabled,
          ...toPublicationScheduleDto({ ...result.schedule, scheduler }),
        });
      }
    }
  }
  return new Hono()
    .on(
      routes.entry.method,
      routes.entry.path,
      describePolicy(routes.entry, {
        summary: "Read an entry's publication schedule",
        tags: ["admin"],
        description:
          "Requires content:read. An active unscheduled entry has null schedule and version.",
        responses: entryResponses,
      }),
      actors.authenticate,
      strictQuery({}),
      validate("param", entryIdParams),
      async (c) => {
        const result = await capabilities
          .schedules()
          .reads.entry(await actors.actor(c), c.req.valid("param").entryId);
        if (!result) return notFound();
        return response(publicationScheduleSchema, {
          now: toIsoTimestamp(result.now),
          intakeEnabled: result.intakeEnabled,
          ...toPublicationScheduleDto(result.schedule),
        });
      },
    )
    .on(
      routes.list.method,
      routes.list.path,
      describePolicy(routes.list, {
        summary: "List pending publications or latest results",
        tags: ["admin"],
        description:
          "Requires content:read. Pending by requested time ascending, results by completion time descending. Invalid or stale continuations return 422. Restart without after.",
        responses: {
          ...errors,
          200: {
            description: "Schedule page",
            content: { "application/json": { schema: resolver(publicationSchedulePageSchema) } },
          },
        },
      }),
      actors.authenticate,
      strictQuery(publicationScheduleQuerySchema.entries),
      validate("query", publicationScheduleQuerySchema),
      async (c) => {
        const query = c.req.valid("query");
        const page = await capabilities
          .schedules()
          .reads.list(await actors.actor(c), { view: query.view, ...cursorPageInput(query) });
        return response(publicationSchedulePageSchema, {
          ...page,
          now: toIsoTimestamp(page.now),
          items: page.items.map((row) => ({
            entryId: row.entryId,
            modelKey: row.modelKey,
            modelLabel: row.modelLabel,
            title: row.title,
            ...toPublicationScheduleDto(row),
          })),
        });
      },
    )
    .on(
      routes.put.method,
      routes.put.path,
      describePolicy(routes.put, {
        summary: "Schedule or replace publication of the latest saved draft",
        tags: ["admin"],
        description:
          "Requires content:publish. Supply expectedRevision or a matching strong If-Match, and the observed schedule version (null for creation). Confirm later saves with acknowledgeLatest=true. New intake requires a future UTC instant.",
        parameters: [
          keyHeader,
          {
            name: "If-Match",
            in: "header",
            required: false,
            description:
              "Strong positive draft revision. Required when expectedRevision is absent. Both must agree.",
            schema: { type: "string", pattern: '^"0*[1-9][0-9]*"$' },
          },
        ],
        responses: {
          ...mutationResponses,
          503: {
            description: "Publication scheduling intake is paused",
            content: { "application/json": { schema: resolver(errorEnvelopeSchema) } },
          },
        },
      }),
      actors.authenticate,
      strictQuery({}),
      validate("param", entryIdParams),
      requireJsonSyntax,
      validate("json", publicationSchedulePutSchema),
      async (c) => {
        const body = c.req.valid("json");
        const draftRevision = revision(body, c.req.raw);
        if (draftRevision < 1)
          return invalid("A positive draft revision is required.", "/expectedRevision");
        return manage(await actors.actor(c), {
          operation: "schedule",
          entryId: c.req.valid("param").entryId,
          requestKey: requestKey(c.req.raw),
          revision: draftRevision,
          expectedVersion: body.expectedVersion,
          requestedAt: Date.parse(body.requestedAt),
          acknowledgeLatest: body.acknowledgeLatest,
        });
      },
    )
    .on(
      routes.cancel.method,
      routes.cancel.path,
      describePolicy(routes.cancel, {
        summary: "Cancel a pending publication",
        tags: ["admin"],
        parameters: [keyHeader],
        description:
          "Requires content:publish and the pending schedule version. Available during an intake pause.",
        responses: mutationResponses,
      }),
      actors.authenticate,
      strictQuery({}),
      validate("param", entryIdParams),
      requireJsonSyntax,
      validate("json", publicationScheduleCancelSchema),
      async (c) =>
        manage(await actors.actor(c), {
          operation: "cancel",
          entryId: c.req.valid("param").entryId,
          requestKey: requestKey(c.req.raw),
          expectedVersion: c.req.valid("json").expectedVersion,
        }),
    );
}
