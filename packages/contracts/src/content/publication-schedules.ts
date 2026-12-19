import { MAX_PAGE_SIZE, MAX_TITLE_LENGTH } from "@lacecms/content";
import * as v from "valibot";
import {
  operationalPageQuerySchema,
  identifierSchema,
  isoTimestampSchema,
  opaqueCursorSchema,
  positiveIntegerSchema,
  toIsoTimestamp,
} from "../shared/primitives.js";
import { actorSummarySchema, type ActorSummaryDto } from "./entries.js";

const deliverySchema = v.strictObject({
  version: v.literal(1),
  type: v.literal("publication-schedule"),
  scheduleId: v.pipe(identifierSchema, v.regex(/\S/u)),
});
export type PublicationScheduleDelivery = v.InferOutput<typeof deliverySchema>;
export function parsePublicationScheduleDelivery(
  body: unknown,
): PublicationScheduleDelivery | null {
  const result = v.safeParse(deliverySchema, body);
  return result.success ? result.output : null;
}

const version = v.pipe(v.string(), v.regex(/\S/u));
const timestamp = v.pipe(
  v.string(),
  v.isoTimestamp(),
  v.check((value) => v.is(isoTimestampSchema, value)),
);
const positive = v.pipe(positiveIntegerSchema, v.maxValue(Number.MAX_SAFE_INTEGER));
const identity = {
  scheduleId: identifierSchema,
  scheduler: actorSummarySchema,
  requestedAt: timestamp,
};
const completed = { ...identity, completedAt: timestamp };
const schedule = v.variant("state", [
  v.strictObject({ ...identity, state: v.literal("pending") }),
  v.strictObject({
    ...completed,
    state: v.literal("published"),
    revision: positive,
    targetVersion: positive,
  }),
  v.strictObject({ ...completed, state: v.literal("current"), revision: positive }),
  v.strictObject({
    ...completed,
    state: v.literal("cancelled"),
    reason: v.picklist(["manual", "published", "unpublished", "trashed"]),
  }),
  v.strictObject({
    ...completed,
    state: v.literal("failed"),
    reason: v.picklist([
      "authority_lost",
      "invalid_draft",
      "route_conflict",
      "dependency_unavailable",
      "attempts_exhausted",
    ]),
  }),
]);
const availability = { now: timestamp, intakeEnabled: v.boolean() };
export const publicationScheduleSchema = v.union([
  v.strictObject({ ...availability, version: v.null(), schedule: v.null() }),
  v.strictObject({ ...availability, version, schedule }),
]);
const item = v.strictObject({
  entryId: identifierSchema,
  title: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_TITLE_LENGTH)),
  modelKey: identifierSchema,
  modelLabel: v.string(),
  version,
  schedule,
});
export const publicationSchedulePageSchema = v.strictObject({
  ...availability,
  items: v.pipe(v.array(item), v.maxLength(MAX_PAGE_SIZE)),
  nextCursor: v.optional(opaqueCursorSchema),
});
export type PublicationScheduleDto = v.InferOutput<typeof publicationScheduleSchema>;
export type PublicationSchedulePageDto = v.InferOutput<typeof publicationSchedulePageSchema>;

interface ScheduleSource {
  scheduleId: string;
  version: string;
  scheduler: ActorSummaryDto;
  requestedAt: number;
  state: v.InferOutput<typeof schedule>["state"];
  completedAt: number | null;
  revision: number | null;
  targetVersion: number | null;
  reason: string | null;
}

/** Explicit allowlist for both joined reads and committed management results. */
export function toPublicationScheduleDto(source: ScheduleSource | null) {
  if (!source) return { version: null, schedule: null };
  const { version, scheduleId, scheduler, state } = source;
  const base = {
    scheduleId,
    scheduler: { id: scheduler.id, displayName: scheduler.displayName },
    requestedAt: toIsoTimestamp(source.requestedAt),
  };
  if (state === "pending") return { version, schedule: { ...base, state } };
  if (source.completedAt === null) throw new TypeError("Missing completion time");
  const receipt = { ...base, completedAt: toIsoTimestamp(source.completedAt) };
  switch (state) {
    case "published":
      return {
        version,
        schedule: {
          ...receipt,
          state,
          revision: source.revision,
          targetVersion: source.targetVersion,
        },
      };
    case "current":
      return { version, schedule: { ...receipt, state, revision: source.revision } };
    case "failed":
    case "cancelled":
      return { version, schedule: { ...receipt, state, reason: source.reason } };
  }
}

export const publicationSchedulePutSchema = v.strictObject({
  expectedVersion: v.nullable(version),
  expectedRevision: v.optional(positive),
  requestedAt: timestamp,
  acknowledgeLatest: v.boolean(),
});
export const publicationScheduleCancelSchema = v.strictObject({ expectedVersion: version });
export const publicationScheduleQuerySchema = v.strictObject({
  ...operationalPageQuerySchema.entries,
  view: v.optional(v.picklist(["pending", "results"]), "pending"),
});
