import { MAX_PAGE_SIZE, MAX_PUBLICATION_SELECTION, MAX_TITLE_LENGTH } from "@lacecms/content";
import * as v from "valibot";
import { buildQueueReceiptSchema } from "../builds/site-builds.js";
import {
  adminPageLimitQuerySchema,
  identifierSchema,
  nonNegativeIntegerSchema,
  opaqueCursorSchema,
} from "../shared/primitives.js";
import { linkImpactAcknowledgmentSchema } from "./links.js";
import { referenceImpactAcknowledgmentSchema } from "./references.js";
import { trashRestoreWarningSchema, trashRevisionSchema, trashTimestampSchema } from "./trash.js";

export const trashGroupReceiptSchema = v.strictObject({ groupId: identifierSchema });
const deliverySchema = v.strictObject({
  version: v.literal(1),
  type: v.literal("trash-group"),
  ...trashGroupReceiptSchema.entries,
});

export type TrashGroupDelivery = v.InferOutput<typeof deliverySchema>;

export function parseTrashGroupDelivery(body: unknown): TrashGroupDelivery | null {
  const parsed = v.safeParse(deliverySchema, body);
  return parsed.success ? parsed.output : null;
}

const entryRevision = { entryId: identifierSchema, expectedRevision: trashRevisionSchema };
const selection = v.pipe(
  v.array(v.strictObject(entryRevision)),
  v.minLength(1),
  v.maxLength(MAX_PUBLICATION_SELECTION),
  v.check((rows) => new Set(rows.map(({ entryId }) => entryId)).size === rows.length),
);
export const trashReviewRequestSchema = v.variant("action", [
  v.strictObject({ action: v.literal("move"), modelKey: identifierSchema, selection }),
  v.strictObject({ action: v.literal("restore"), selection }),
  v.strictObject({ action: v.literal("purge"), selection }),
  v.strictObject({ action: v.literal("empty") }),
]);

const reviewedEntry = {
  ...entryRevision,
  title: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_TITLE_LENGTH)),
  modelKey: identifierSchema,
};
const reviewIdentity = {
  reviewId: identifierSchema,
  expiresAt: trashTimestampSchema,
  total: nonNegativeIntegerSchema,
};
const reviewedRows = v.pipe(
  v.array(v.strictObject(reviewedEntry)),
  v.minLength(1),
  v.maxLength(MAX_PUBLICATION_SELECTION),
);
const moveRows = v.pipe(
  v.array(
    v.strictObject({
      ...reviewedEntry,
      publishedSnapshotId: v.nullable(identifierSchema),
      typedReferences: v.strictObject({
        publishedBlockerCount: nonNegativeIntegerSchema,
        draftUseCount: nonNegativeIntegerSchema,
        receipt: v.optional(opaqueCursorSchema),
      }),
      urlLinks: v.strictObject({
        publishedVisibleCount: nonNegativeIntegerSchema,
        publishedHiddenCount: nonNegativeIntegerSchema,
        draftUseCount: nonNegativeIntegerSchema,
        receipt: opaqueCursorSchema,
      }),
    }),
  ),
  v.minLength(1),
  v.maxLength(MAX_PUBLICATION_SELECTION),
);
export const trashReviewSchema = v.variant("action", [
  v.strictObject({
    ...reviewIdentity,
    action: v.literal("move"),
    modelKey: identifierSchema,
    draftCount: nonNegativeIntegerSchema,
    publishedCount: nonNegativeIntegerSchema,
    rows: moveRows,
  }),
  v.strictObject({ ...reviewIdentity, action: v.literal("restore"), rows: reviewedRows }),
  v.strictObject({ ...reviewIdentity, action: v.literal("purge"), rows: reviewedRows }),
  v.strictObject({ ...reviewIdentity, action: v.literal("empty") }),
]);

const acknowledgment = v.pipe(
  v.strictObject({
    entryId: identifierSchema,
    draftReferences: v.optional(referenceImpactAcknowledgmentSchema),
    publishedLinks: v.optional(linkImpactAcknowledgmentSchema),
  }),
  v.check(({ draftReferences, publishedLinks }) => !!(draftReferences ?? publishedLinks)),
);
export const trashGroupConfirmRequestSchema = v.strictObject({
  reviewId: identifierSchema,
  confirmed: v.literal(true),
  confirmation: v.optional(v.literal("DELETE")),
  acknowledgments: v.optional(
    v.pipe(
      v.array(acknowledgment),
      v.maxLength(MAX_PUBLICATION_SELECTION),
      v.check((rows) => new Set(rows.map(({ entryId }) => entryId)).size === rows.length),
    ),
  ),
});

const groupItem = { ...reviewedEntry, ordinal: nonNegativeIntegerSchema };
const groupItemSchema = v.union([
  v.strictObject({ ...groupItem, status: v.picklist(["pending", "skipped", "purged"]) }),
  v.strictObject({
    ...groupItem,
    status: v.literal("moved"),
    removedPublicVersion: v.nullable(nonNegativeIntegerSchema),
  }),
  v.strictObject({
    ...groupItem,
    status: v.literal("restored"),
    warnings: v.array(trashRestoreWarningSchema),
  }),
  v.strictObject({
    ...groupItem,
    status: v.literal("failed"),
    reason: v.picklist([
      "AUTHORIZATION_DENIED",
      "CONTENT_INVALID_STATE",
      "CONTENT_LINKS_IN_USE",
      "CONTENT_LINK_IMPACT_CHANGED",
      "CONTENT_REFERENCE_IMPACT_CHANGED",
      "CONTENT_REFERENCES_IN_USE",
      "CONTENT_REFERENCE_REVIEW_REQUIRED",
      "CONTENT_REVISION_CONFLICT",
      "ENTRY_MISSING",
      "RETRY_EXHAUSTED",
    ]),
  }),
]);
export const trashGroupQuerySchema = v.strictObject({
  cursor: v.optional(
    v.pipe(opaqueCursorSchema, v.description("Opaque continuation bound to this group.")),
  ),
  limit: adminPageLimitQuerySchema,
});
export const trashGroupPageSchema = v.strictObject({
  ...trashGroupReceiptSchema.entries,
  action: v.picklist(["move", "restore", "purge", "empty"]),
  total: nonNegativeIntegerSchema,
  completed: nonNegativeIntegerSchema,
  counts: v.strictObject({
    pending: nonNegativeIntegerSchema,
    moved: nonNegativeIntegerSchema,
    restored: nonNegativeIntegerSchema,
    purged: nonNegativeIntegerSchema,
    skipped: nonNegativeIntegerSchema,
    failed: nonNegativeIntegerSchema,
  }),
  items: v.pipe(v.array(groupItemSchema), v.maxLength(MAX_PAGE_SIZE)),
  closedAt: v.nullable(trashTimestampSchema),
  build: v.nullable(buildQueueReceiptSchema),
  nextCursor: v.optional(opaqueCursorSchema),
});

export type TrashReviewRequestDto = v.InferOutput<typeof trashReviewRequestSchema>;
export type TrashReviewDto = v.InferOutput<typeof trashReviewSchema>;
export type TrashGroupConfirmRequestDto = v.InferOutput<typeof trashGroupConfirmRequestSchema>;
export type TrashGroupReceiptDto = v.InferOutput<typeof trashGroupReceiptSchema>;
export type TrashGroupPageDto = v.InferOutput<typeof trashGroupPageSchema>;
