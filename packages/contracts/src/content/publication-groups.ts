import { MAX_PUBLICATION_SELECTION, MAX_PAGE_SIZE } from "@lacecms/content";
import * as v from "valibot";
import { buildQueueReceiptSchema } from "../builds/site-builds.js";
import {
  identifierSchema,
  nonNegativeIntegerSchema,
  positiveIntegerSchema,
  isoTimestampSchema,
  adminPageLimitQuerySchema,
} from "../shared/primitives.js";

const deliverySchema = v.strictObject({ version: v.literal(1), groupId: identifierSchema });
export type PublicationGroupDelivery = v.InferOutput<typeof deliverySchema>;
export function parsePublicationGroupDelivery(body: unknown): PublicationGroupDelivery | null {
  const result = v.safeParse(deliverySchema, body);
  return result.success ? result.output : null;
}

const selection = {
  entryId: identifierSchema,
  revision: v.pipe(positiveIntegerSchema, v.safeInteger()),
};
export const publicationGroupRequestSchema = v.strictObject({
  selection: v.pipe(
    v.array(v.strictObject(selection)),
    v.minLength(1),
    v.maxLength(MAX_PUBLICATION_SELECTION),
    v.check(
      (rows) => new Set(rows.map((row) => row.entryId)).size === rows.length,
      "Each entry may be selected only once.",
    ),
  ),
});
export type PublicationGroupRequestDto = v.InferOutput<typeof publicationGroupRequestSchema>;
export const publicationGroupConfigSchema = v.strictObject({
  available: v.boolean(),
  selectionLimit: positiveIntegerSchema,
});
export type PublicationGroupConfigDto = v.InferOutput<typeof publicationGroupConfigSchema>;
export const publicationGroupReceiptSchema = v.strictObject({ groupId: identifierSchema });
export type PublicationGroupReceiptDto = v.InferOutput<typeof publicationGroupReceiptSchema>;
export const publicationGroupQuerySchema = v.strictObject({
  after: v.optional(v.pipe(v.string(), v.regex(/^(?:0|[1-9][0-9]{0,8})$/u))),
  limit: adminPageLimitQuerySchema,
});
export const publicationGroupPageSchema = v.strictObject({
  groupId: identifierSchema,
  closedAt: v.nullable(isoTimestampSchema),
  counts: v.strictObject({
    pending: nonNegativeIntegerSchema,
    published: nonNegativeIntegerSchema,
    current: nonNegativeIntegerSchema,
    failed: nonNegativeIntegerSchema,
  }),
  receipt: v.nullable(buildQueueReceiptSchema),
  items: v.pipe(
    v.array(
      v.strictObject({
        ...selection,
        ordinal: nonNegativeIntegerSchema,
        label: v.string(),
        state: v.picklist(["pending", "published", "current", "failed"]),
        reason: v.nullable(v.string()),
        fieldPath: v.nullable(v.string()),
        blocker: v.nullable(identifierSchema),
      }),
    ),
    v.maxLength(MAX_PAGE_SIZE),
  ),
  nextCursor: v.optional(v.string()),
});
export type PublicationGroupPageDto = v.InferOutput<typeof publicationGroupPageSchema>;
