import * as v from "valibot";
import { backupFailureReasons } from "@lacecms/domain";
import { isoTimestampSchema } from "../shared/primitives.js";

const runId = v.pipe(v.string(), v.uuid());
const runIdentity = { id: runId, acceptedAt: isoTimestampSchema };
const started = { ...runIdentity, startedAt: isoTimestampSchema };
const capture = { ...started, capturedAt: v.optional(isoTimestampSchema) };

export const backupFailureReasonSchema = v.picklist(backupFailureReasons);
export const backupStartRequestSchema = v.strictObject({ expectedLatestRunId: v.nullable(runId) });
export const backupReceiptSchema = v.strictObject({ runId });
export const backupRunSchema = v.variant("phase", [
  v.strictObject({ ...runIdentity, phase: v.literal("queued") }),
  v.strictObject({ ...started, phase: v.literal("preparing") }),
  v.strictObject({ ...started, phase: v.literal("capturing") }),
  v.strictObject({
    ...capture,
    phase: v.literal("resuming"),
    reason: v.optional(backupFailureReasonSchema),
  }),
  v.strictObject({
    ...started,
    phase: v.literal("succeeded"),
    capturedAt: isoTimestampSchema,
    finishedAt: isoTimestampSchema,
  }),
  v.strictObject({
    ...capture,
    phase: v.literal("failed"),
    finishedAt: isoTimestampSchema,
    reason: backupFailureReasonSchema,
    recoveryRequired: v.boolean(),
  }),
]);
export const backupStatusSchema = v.variant("availability", [
  v.strictObject({
    availability: v.literal("disabled"),
    canStart: v.literal(false),
    latestRun: v.null(),
  }),
  v.strictObject({
    availability: v.literal("unavailable"),
    canStart: v.literal(false),
    latestRun: v.nullable(backupRunSchema),
  }),
  v.strictObject({
    availability: v.literal("ready"),
    canStart: v.boolean(),
    latestRun: v.nullable(backupRunSchema),
  }),
]);

export type BackupFailureReason = v.InferOutput<typeof backupFailureReasonSchema>;
export type BackupStartRequestDto = v.InferOutput<typeof backupStartRequestSchema>;
export type BackupReceiptDto = v.InferOutput<typeof backupReceiptSchema>;
export type BackupRunDto = v.InferOutput<typeof backupRunSchema>;
export type BackupStatusDto = v.InferOutput<typeof backupStatusSchema>;
