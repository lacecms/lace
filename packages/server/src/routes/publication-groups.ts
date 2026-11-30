import {
  errorEnvelopeSchema,
  identifierSchemaPublic,
  idempotencyKeySchema,
  publicationGroupConfigSchema,
  publicationGroupPageSchema,
  publicationGroupQuerySchema,
  publicationGroupReceiptSchema,
  publicationGroupRequestSchema,
  toIsoTimestamp,
  transportError,
} from "@lacecms/contracts";
import { Hono } from "hono";
import { resolver } from "hono-openapi";
import * as v from "valibot";
import type { RouteContext } from "../composition/route-context.js";
import { v1Routes } from "../routing/v1-routes.js";
import { contentModel } from "../shared/content-config.js";
import {
  AuthorizationError,
  invalid,
  response,
  errorResponse,
  noStore,
  notFound,
} from "../shared/http.js";
import { modelKeyParams, optionalIdempotencyKey } from "../shared/request.js";
import {
  describePolicy,
  validate,
  authenticationFailure,
  authorizationFailure,
  validationFailure,
  conflictFailure,
  openApiParameterSchema,
} from "../shared/openapi.js";

const { config, submit, status } = v1Routes.publicationGroups;
const errors = { ...authenticationFailure(), ...authorizationFailure() };
const groupParams = v.strictObject({ ...modelKeyParams.entries, groupId: identifierSchemaPublic });
export function createPublicationGroupRoutes({ actors, capabilities }: RouteContext) {
  const groups = capabilities.publicationGroups;
  return new Hono()
    .on(
      config.method,
      config.path,
      describePolicy(config, {
        summary: "Read bulk publication availability and selection limit",
        tags: ["admin"],
        responses: {
          ...errors,
          200: {
            description: "Bulk publication capability",
            content: { "application/json": { schema: resolver(publicationGroupConfigSchema) } },
          },
        },
      }),
      async (c) =>
        response(publicationGroupConfigSchema, groups.config(await actors.actor(c)), 200, noStore),
    )
    .on(
      submit.method,
      submit.path,
      describePolicy(submit, {
        summary: "Submit confirmed collection revisions for publication",
        tags: ["admin"],
        parameters: [
          {
            in: "header",
            name: "Idempotency-Key",
            required: true,
            schema: openApiParameterSchema(idempotencyKeySchema, { errorMode: "ignore" }),
          },
        ],
        responses: {
          ...errors,
          ...validationFailure(),
          ...conflictFailure("Submission key already used for different revisions or collection"),
          503: {
            description: "Bulk admission is unavailable",
            content: { "application/json": { schema: resolver(errorEnvelopeSchema) } },
          },
          202: {
            description: "Durably admitted group or replay",
            content: { "application/json": { schema: resolver(publicationGroupReceiptSchema) } },
          },
        },
      }),
      actors.authenticate,
      validate("param", modelKeyParams),
      validate("json", publicationGroupRequestSchema),
      async (c) => {
        const { modelKey } = c.req.valid("param");
        const key = optionalIdempotencyKey(c.req.raw);
        if (!key) invalid("Idempotency-Key is required.");
        const result = await groups.submit(
          await actors.actor(c),
          modelKey,
          key,
          c.req.valid("json").selection,
          contentModel(capabilities.config, modelKey)?.kind === "collection",
        );
        switch (result.kind) {
          case "accepted":
            c.set("lace.publicationGroup", { modelKey, groupId: result.groupId });
            return response(
              publicationGroupReceiptSchema,
              { groupId: result.groupId },
              202,
              noStore,
            );
          case "forbidden":
            throw new AuthorizationError();
          case "conflict":
            return errorResponse(transportError("CONFLICT"), noStore);
          case "unavailable":
            return errorResponse(transportError("PUBLICATION_GROUP_UNAVAILABLE"), noStore);
          case "invalid":
            return invalid("Select entries from one configured collection.", "/selection");
        }
      },
    )
    .on(
      status.method,
      status.path,
      describePolicy(status, {
        summary: "Read a page of the submitting administrator’s publication results",
        tags: ["admin"],
        responses: {
          ...errors,
          ...validationFailure(),
          404: {
            description: "Group is absent, expired or outside this actor and collection",
            content: { "application/json": { schema: resolver(errorEnvelopeSchema) } },
          },
          200: {
            description: "Counts, confirmed revisions and covering build receipt",
            content: { "application/json": { schema: resolver(publicationGroupPageSchema) } },
          },
        },
      }),
      actors.authenticate,
      validate("param", groupParams),
      validate("query", publicationGroupQuerySchema),
      async (c) => {
        const { modelKey, groupId } = c.req.valid("param");
        const { after, limit } = c.req.valid("query");
        const page = await groups.page(
          await actors.actor(c),
          modelKey,
          groupId,
          Number(after ?? -1),
          limit,
        );
        if (!page) return notFound();
        const total = Object.values(page.counts).reduce((sum, n) => sum + n, 0);
        const last = page.items.at(-1);
        return response(
          publicationGroupPageSchema,
          {
            ...page,
            groupId,
            closedAt: page.closedAt === null ? null : toIsoTimestamp(page.closedAt),
            ...(last && last.ordinal + 1 < total && { nextCursor: String(last.ordinal) }),
          },
          200,
          noStore,
        );
      },
    );
}
