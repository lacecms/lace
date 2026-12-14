import type { TrashReview, TrashReviewScope } from "@lacecms/application";
import {
  identifierSchemaPublic,
  idempotencyKeySchema,
  toIsoTimestamp,
  transportError,
  trashGroupConfirmRequestSchema,
  trashGroupPageSchema,
  trashGroupQuerySchema,
  trashGroupReceiptSchema,
  trashReviewRequestSchema,
  trashReviewSchema,
  type TrashReviewRequestDto,
} from "@lacecms/contracts";
import { Hono } from "hono";
import { resolver } from "hono-openapi";
import * as v from "valibot";
import type { RouteContext } from "../composition/route-context.js";
import { v1Routes } from "../routing/v1-routes.js";
import { entryId, trashModelKey } from "../shared/application-input.js";
import { AuthorizationError, errorResponse, invalid, notFound, response } from "../shared/http.js";
import {
  authenticationFailure,
  authorizationFailure,
  conflictFailure,
  describePolicy,
  notFoundFailure,
  validate,
  validationFailure,
} from "../shared/openapi.js";
import { cursorPageInput, requireJsonSyntax, strictQuery } from "../shared/request.js";

const routes = v1Routes.trashGroups;
const groupParams = v.strictObject({ groupId: identifierSchemaPublic });
const requestKeyHeader = v.object({
  "idempotency-key": v.pipe(
    idempotencyKeySchema,
    v.description("An actor-scoped key for replaying and recovering a confirmed admission."),
  ),
});

function reviewScope(input: TrashReviewRequestDto): TrashReviewScope {
  if (input.action === "empty") return input;
  const selection = input.selection.map((item) => ({ ...item, entryId: entryId(item.entryId) }));
  return input.action === "move"
    ? { action: input.action, modelKey: trashModelKey(input.modelKey), selection }
    : { action: input.action, selection };
}

function reviewDto(review: TrashReview) {
  const identity = { reviewId: review.reviewId, expiresAt: toIsoTimestamp(review.expiresAt) };
  if (review.action === "empty")
    return { ...identity, action: review.action, total: review.membership.count };
  const result = { ...identity, total: review.rows.length };
  return review.action === "move"
    ? {
        ...result,
        action: review.action,
        modelKey: review.modelKey,
        draftCount: review.draftCount,
        publishedCount: review.publishedCount,
        rows: review.rows,
      }
    : { ...result, action: review.action, rows: review.rows };
}

export function createTrashGroupRoutes({ actors, capabilities }: RouteContext) {
  const { trashGroups } = capabilities;
  const errors = { ...authenticationFailure(), ...authorizationFailure(), ...validationFailure() };
  return new Hono()
    .on(
      routes.review.method,
      routes.review.path,
      describePolicy(routes.review, {
        summary: "Review a selection for a Trash operation",
        description:
          "Reviews are bound to the submitting session actor and expire after 15 minutes. Move is scoped to one collection. Empty reviews the whole site. Use the existing link and reference impact routes for detailed locations.",
        tags: ["admin"],
        responses: {
          ...errors,
          ...conflictFailure("TRASH_REVIEW_CHANGED. The selection changed."),
          200: {
            description: "Reviewed title and revision summaries, counts and impact receipts",
            content: { "application/json": { schema: resolver(trashReviewSchema) } },
          },
        },
      }),
      actors.authenticate,
      strictQuery({}),
      requireJsonSyntax,
      validate("json", trashReviewRequestSchema),
      async (context) => {
        const result = await trashGroups().review(
          await actors.actor(context),
          reviewScope(context.req.valid("json")),
        );
        switch (result.status) {
          case "reviewed":
            return response(trashReviewSchema, reviewDto(result.review));
          case "forbidden":
            throw new AuthorizationError();
          case "invalid":
            return invalid("The selection is invalid for this operation.", "/selection");
          case "stale":
            return errorResponse(transportError("TRASH_REVIEW_CHANGED"));
        }
      },
    )
    .on(
      routes.confirm.method,
      routes.confirm.path,
      describePolicy(routes.confirm, {
        summary: "Confirm a reviewed Trash operation",
        description:
          "Confirm the current selection and all applicable impacts. Selected permanent deletion and Empty trash require DELETE in the confirmation field.",
        tags: ["admin"],
        responses: {
          ...errors,
          ...conflictFailure(
            "TRASH_REVIEW_EXPIRED, TRASH_REVIEW_CHANGED or TRASH_REQUEST_KEY_CONFLICT.",
          ),
          202: {
            description: "Durably admitted group or identical authorized replay",
            content: { "application/json": { schema: resolver(trashGroupReceiptSchema) } },
          },
        },
      }),
      actors.authenticate,
      strictQuery({}),
      validate("header", requestKeyHeader),
      requireJsonSyntax,
      validate("json", trashGroupConfirmRequestSchema),
      async (context) => {
        const { acknowledgments, confirmation, confirmed, reviewId } = context.req.valid("json");
        const result = await trashGroups().confirm(await actors.actor(context), {
          confirmed,
          reviewId,
          ...(confirmation === undefined ? {} : { confirmation }),
          requestKey: context.req.valid("header")["idempotency-key"],
          ...(acknowledgments === undefined
            ? {}
            : {
                acknowledgments: acknowledgments.map(
                  ({ entryId: id, draftReferences, publishedLinks }) => ({
                    entryId: entryId(id),
                    ...(draftReferences === undefined ? {} : { draftReferences }),
                    ...(publishedLinks === undefined ? {} : { publishedLinks }),
                  }),
                ),
              }),
        });
        switch (result.status) {
          case "accepted":
          case "replayed":
            return response(trashGroupReceiptSchema, { groupId: result.groupId }, 202);
          case "forbidden":
            throw new AuthorizationError();
          case "invalid":
            return invalid("The confirmation does not match the reviewed Trash operation.");
          case "expired":
            return errorResponse(transportError("TRASH_REVIEW_EXPIRED"));
          case "stale":
            return errorResponse(transportError("TRASH_REVIEW_CHANGED"));
          case "key-conflict":
            return errorResponse(transportError("TRASH_REQUEST_KEY_CONFLICT"));
        }
      },
    )
    .on(
      routes.recover.method,
      routes.recover.path,
      describePolicy(routes.recover, {
        summary: "Recover an admitted Trash group by request key",
        tags: ["admin"],
        responses: {
          ...errors,
          ...notFoundFailure(),
          200: {
            description: "The submitting actor’s admitted group",
            content: { "application/json": { schema: resolver(trashGroupReceiptSchema) } },
          },
        },
      }),
      actors.authenticate,
      strictQuery({}),
      validate("header", requestKeyHeader),
      async (context) => {
        const result = await trashGroups().recover(
          await actors.actor(context),
          context.req.valid("header")["idempotency-key"],
        );
        return result === null ? notFound() : response(trashGroupReceiptSchema, result);
      },
    )
    .on(
      routes.status.method,
      routes.status.path,
      describePolicy(routes.status, {
        summary: "Read a page of the submitting actor’s Trash group results",
        tags: ["admin"],
        responses: {
          ...errors,
          ...notFoundFailure(),
          200: {
            description: "Progress, ordered outcomes and covering build receipt",
            content: { "application/json": { schema: resolver(trashGroupPageSchema) } },
          },
        },
      }),
      actors.authenticate,
      validate("param", groupParams),
      strictQuery(trashGroupQuerySchema.entries),
      validate("query", trashGroupQuerySchema),
      async (context) => {
        const { cursor, limit } = context.req.valid("query");
        const page = await trashGroups().page(
          await actors.actor(context),
          context.req.valid("param").groupId,
          cursorPageInput({ after: cursor, limit }),
        );
        if (page === null) return notFound();
        return response(trashGroupPageSchema, {
          ...page,
          completed: page.total - page.counts.pending,
          closedAt: page.closedAt === null ? null : toIsoTimestamp(page.closedAt),
        });
      },
    );
}
