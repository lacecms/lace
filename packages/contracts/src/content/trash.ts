import { MAX_ENTRY_SEARCH_LENGTH, MAX_PAGE_SIZE, MAX_TITLE_LENGTH } from "@lacecms/content";
import * as v from "valibot";
import {
  adminPageLimitQuerySchema,
  identifierSchema,
  isoTimestampSchema,
  jsonPointerSchema,
  nonNegativeIntegerSchema,
  opaqueCursorSchema,
  positiveIntegerSchema,
} from "../shared/primitives.js";
import { actorSummarySchema, draftSnapshotSchema } from "./entries.js";
import { collectionModelRouteSchema } from "./models.js";

export const trashRevisionSchema = v.pipe(
  positiveIntegerSchema,
  v.maxValue(Number.MAX_SAFE_INTEGER),
);
export const trashTimestampSchema = v.pipe(
  v.string(),
  v.isoTimestamp(),
  v.check((timestamp) => v.is(isoTimestampSchema, timestamp)),
);

export const trashRevisionHeaderSchema = v.pipe(
  v.string(),
  v.regex(/^[1-9][0-9]*(?![\s\S])/u),
  v.transform(Number),
  v.check((revision) => Number.isSafeInteger(revision)),
);

export const trashListQuerySchema = v.strictObject({
  q: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.maxLength(MAX_ENTRY_SEARCH_LENGTH),
      v.description(
        "Literal title substring search, subject to the runtime collection search limits.",
      ),
    ),
  ),
  modelKey: v.optional(identifierSchema),
  limit: adminPageLimitQuerySchema,
  cursor: v.optional(
    v.pipe(
      opaqueCursorSchema,
      v.description("Continuation bound to the collection and title search."),
    ),
  ),
});

const trashListItemSchema = v.strictObject({
  entryId: identifierSchema,
  modelKey: identifierSchema,
  modelLabel: v.string(),
  title: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_TITLE_LENGTH)),
  revision: trashRevisionSchema,
  deletedBy: actorSummarySchema,
  deletedAt: trashTimestampSchema,
  purgeAt: v.nullable(trashTimestampSchema),
});

export const trashListPageSchema = v.strictObject({
  items: v.pipe(v.array(trashListItemSchema), v.maxLength(MAX_PAGE_SIZE)),
  nextCursor: v.optional(opaqueCursorSchema),
  total: v.pipe(nonNegativeIntegerSchema, v.description("Site-wide count before filters.")),
  cleanup: v.picklist(["enabled", "paused"]),
  now: trashTimestampSchema,
});

export const restoreTrashEntryRequestSchema = v.strictObject({
  expectedRevision: trashRevisionSchema,
});
export const purgeTrashEntryRequestSchema = v.strictObject({
  expectedRevision: trashRevisionSchema,
  confirmation: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_TITLE_LENGTH)),
});

export const trashRestoreWarningSchema = v.strictObject({
  path: jsonPointerSchema,
  targetId: identifierSchema,
  reason: v.literal("unavailable-reference"),
});

export const restoreTrashEntryResultSchema = v.strictObject({
  entry: v.strictObject({
    id: identifierSchema,
    model: collectionModelRouteSchema,
    draft: draftSnapshotSchema,
    updatedBy: actorSummarySchema,
  }),
  warnings: v.array(trashRestoreWarningSchema),
});

export type TrashListQueryDto = v.InferOutput<typeof trashListQuerySchema>;
export type TrashListPageDto = v.InferOutput<typeof trashListPageSchema>;
export type RestoreTrashEntryResultDto = v.InferOutput<typeof restoreTrashEntryResultSchema>;
