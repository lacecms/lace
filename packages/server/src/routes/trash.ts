import { opaqueCursor } from "@lacecms/application";
import {
  LaceError,
  purgeTrashEntryRequestSchema,
  restoreTrashEntryRequestSchema,
  restoreTrashEntryResultSchema,
  toIsoTimestamp,
  transportError,
  trashListPageSchema,
  trashListQuerySchema,
} from "@lacecms/contracts";
import { Hono } from "hono";
import { resolver } from "hono-openapi";
import type { RouteContext } from "../composition/route-context.js";
import { v1Routes } from "../routing/v1-routes.js";
import { entryId, trashModelKey } from "../shared/application-input.js";
import { bodyResponse, errorResponse, invalid, notFound, response } from "../shared/http.js";
import {
  authenticationFailure,
  authorizationFailure,
  conflictFailure,
  describePolicy,
  notFoundFailure,
  validate,
  validationFailure,
} from "../shared/openapi.js";
import { entryIdParams, requireJsonSyntax, strictQuery } from "../shared/request.js";

const routes = v1Routes.trash;

function commandFailure(status: "missing" | "stale" | "forbidden") {
  if (status === "missing") return notFound();
  if (status === "forbidden") return errorResponse(transportError("AUTHORIZATION_DENIED"));
  throw new LaceError("CONTENT_REVISION_CONFLICT", "The retained revision changed.");
}

export function createTrashRoutes({ actors, capabilities }: RouteContext) {
  const { trash, adminEntryDto } = capabilities;
  const errors = {
    ...authenticationFailure(),
    ...authorizationFailure(),
    ...validationFailure(),
  };
  const commandErrors = {
    ...errors,
    ...notFoundFailure(),
    ...conflictFailure("The retained draft revision or state changed"),
  };
  return new Hono()
    .on(
      routes.list.method,
      routes.list.path,
      describePolicy(routes.list, {
        summary: "List entries in Trash",
        description:
          "Requires content:write. The site-wide total is independent of the title search, collection filter and page.",
        tags: ["admin"],
        responses: {
          200: {
            description: "Retained entry page, cleanup status and server time",
            content: { "application/json": { schema: resolver(trashListPageSchema) } },
          },
          ...errors,
        },
      }),
      actors.authenticate,
      strictQuery(trashListQuerySchema.entries),
      validate("query", trashListQuerySchema),
      async (context) => {
        const { q, modelKey, limit, cursor } = context.req.valid("query");
        const page = await trash().list(await actors.actor(context), {
          limit,
          ...(q === undefined ? {} : { q }),
          ...(modelKey === undefined ? {} : { modelKey: trashModelKey(modelKey) }),
          ...(cursor === undefined ? {} : { after: opaqueCursor(cursor) }),
        });
        return response(trashListPageSchema, {
          ...page,
          items: page.items.map((item) => ({
            ...item,
            deletedAt: toIsoTimestamp(item.deletedAt),
            purgeAt: item.purgeAt === null ? null : toIsoTimestamp(item.purgeAt),
          })),
          now: toIsoTimestamp(page.now),
        });
      },
    )
    .on(
      routes.restore.method,
      routes.restore.path,
      describePolicy(routes.restore, {
        summary: "Restore a retained entry as a draft",
        description: "Requires content:write and the reviewed retained draft revision.",
        tags: ["admin"],
        responses: {
          200: {
            description: "Restored draft with any unavailable-reference locations",
            content: { "application/json": { schema: resolver(restoreTrashEntryResultSchema) } },
          },
          ...commandErrors,
        },
      }),
      actors.authenticate,
      strictQuery({}),
      validate("param", entryIdParams),
      requireJsonSyntax,
      validate("json", restoreTrashEntryRequestSchema),
      async (context) => {
        const actor = await actors.actor(context);
        const result = await trash().restore(actor, {
          entryId: entryId(context.req.valid("param").entryId),
          ...context.req.valid("json"),
        });
        switch (result.status) {
          case "restored":
            return response(restoreTrashEntryResultSchema, {
              entry: await adminEntryDto(actor, result.entry),
              warnings: result.warnings,
            });
          case "incompatible-model":
          case "invalid-graph":
            return errorResponse(transportError("CONFLICT"));
          default:
            return commandFailure(result.status);
        }
      },
    )
    .on(
      routes.purge.method,
      routes.purge.path,
      describePolicy(routes.purge, {
        summary: "Permanently delete a retained entry",
        description:
          "Requires content:purge, the reviewed retained draft revision and the exact saved title as confirmation.",
        tags: ["admin"],
        responses: { 204: { description: "Retained entry permanently deleted" }, ...commandErrors },
      }),
      actors.authenticate,
      strictQuery({}),
      validate("param", entryIdParams),
      requireJsonSyntax,
      validate("json", purgeTrashEntryRequestSchema),
      async (context) => {
        const result = await trash().purge(await actors.actor(context), {
          entryId: entryId(context.req.valid("param").entryId),
          ...context.req.valid("json"),
        });
        switch (result.status) {
          case "purged":
            return bodyResponse(null, 204);
          case "confirmation-mismatch":
            return invalid("Confirmation must match the saved title exactly.", "/confirmation");
          default:
            return commandFailure(result.status);
        }
      },
    );
}
