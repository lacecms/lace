import * as v from "valibot";
import { backupFailureReasons } from "@lacecms/domain";
import { backupStartRequestSchema } from "./backups.js";
import { idempotencyKeySchema } from "../shared/primitives.js";

export const backupRunnerPath = "/_lace/backup-runner";
export const backupCoordinatorBinding = "BACKUP_COORDINATOR";
const id = v.pipe(v.string(), v.uuid());
const claim = { id, generation: id };
const transition = v.variant("kind", [
  v.strictObject({ kind: v.literal("prepare") }),
  v.strictObject({ kind: v.literal("capture") }),
  v.strictObject({
    kind: v.literal("resume"),
    capture: v.union([
      v.strictObject({ capturedAt: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) }),
      v.strictObject({
        reason: v.picklist(
          backupFailureReasons.filter((reason) => reason !== "service_resume_failed"),
        ),
      }),
    ]),
  }),
  v.strictObject({ kind: v.literal("finish"), recovered: v.boolean() }),
]);
const command = v.variant("kind", [
  v.strictObject({ kind: v.literal("latest") }),
  v.strictObject({ kind: v.literal("heartbeat"), ready: v.boolean() }),
  v.strictObject({
    kind: v.literal("transition"),
    claim: v.strictObject(claim),
    change: transition,
  }),
  v.strictObject({ kind: v.literal("close"), ...claim }),
  v.strictObject({ kind: v.literal("drained"), ...claim }),
  v.strictObject({ kind: v.literal("open"), ...claim, clearUnresolved: v.boolean() }),
]);
export const workerBackupCommandSchema = command;
export type WorkerBackupCommand = v.InferOutput<typeof command>;
export const backupHandoffSchema = v.strictObject({
  ...backupStartRequestSchema.entries,
  idempotencyKey: idempotencyKeySchema,
  actorId: v.pipe(v.string(), v.minLength(1), v.maxLength(255)),
});
export const backupCoordinatorCommandSchema = v.union([
  command,
  v.variant("kind", [
    v.strictObject({ kind: v.literal("status") }),
    v.strictObject({ kind: v.literal("request"), request: backupHandoffSchema }),
    v.strictObject({ kind: v.literal("admit"), id }),
    v.strictObject({ kind: v.literal("release"), id }),
  ]),
]);
export type BackupCoordinatorCommand = v.InferOutput<typeof backupCoordinatorCommandSchema>;

export function parseWorkerBackupCommand(value: unknown): WorkerBackupCommand | undefined {
  const parsed = v.safeParse(workerBackupCommandSchema, value);
  return parsed.success ? parsed.output : undefined;
}

export function parseBackupCoordinatorCommand(
  value: unknown,
): BackupCoordinatorCommand | undefined {
  const parsed = v.safeParse(backupCoordinatorCommandSchema, value);
  return parsed.success ? parsed.output : undefined;
}
