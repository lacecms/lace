import type { BackupFailureReason, BackupRun, BackupStatus } from "@lacecms/domain";
import type { BackupRequest, BackupRequestResult } from "../ports/backup.js";

export interface BackupJob {
  readonly request: BackupRequest;
  readonly run: BackupRun;
  readonly generation: string | null;
}

export interface BackupState {
  readonly readyUntil: number;
  readonly latest: BackupJob | null;
}

export const initialBackupState: BackupState = { readyUntil: 0, latest: null };

function busy(run: BackupRun | undefined): boolean {
  if (run === undefined || run.phase === "succeeded") return false;
  return run.phase !== "failed" || run.recoveryRequired;
}

export function readBackupState(state: BackupState, now: number): BackupStatus {
  const latestRun = state.latest?.run ?? null;
  if (state.readyUntil <= now) return { availability: "unavailable", canStart: false, latestRun };
  return { availability: "ready", canStart: !busy(state.latest?.run), latestRun };
}

/** Called within a single coordinator transaction. Returning no job leaves storage untouched. */
export function admitBackup(
  state: BackupState,
  input: BackupRequest,
  now: number,
  id: string,
): { readonly result: BackupRequestResult; readonly job?: BackupJob } {
  const latest = state.latest;
  if (
    latest?.request.actorId === input.actorId &&
    latest.request.idempotencyKey === input.idempotencyKey
  ) {
    if (latest.request.expectedLatestRunId !== input.expectedLatestRunId)
      return { result: { kind: "rejected", code: "BACKUP_IDEMPOTENCY_CONFLICT" } };
    return { result: { kind: "accepted", receipt: { runId: latest.run.id } } };
  }
  if (busy(latest?.run)) return { result: { kind: "rejected", code: "BACKUP_BUSY" } };
  if (state.readyUntil <= now) return { result: { kind: "rejected", code: "BACKUP_UNAVAILABLE" } };
  if (input.expectedLatestRunId !== (latest?.run.id ?? null))
    return { result: { kind: "rejected", code: "BACKUP_STATE_CHANGED" } };
  const run = { id, acceptedAt: now, phase: "queued" } as const;
  return {
    result: { kind: "accepted", receipt: { runId: id } },
    job: { request: input, run, generation: null },
  };
}

export type BackupTransition =
  | { readonly kind: "prepare" }
  | { readonly kind: "capture" }
  | {
      readonly kind: "resume";
      readonly capture:
        | { readonly capturedAt: number }
        | { readonly reason: Exclude<BackupFailureReason, "service_resume_failed"> };
    }
  | { readonly kind: "finish"; readonly recovered: boolean };

/** The adapter persists the transition atomically before its next external side effect. */
export function transitionBackup(
  job: BackupJob,
  id: string,
  generation: string,
  change: BackupTransition,
  now: number,
): BackupJob | undefined {
  const { run } = job;
  if (run.id !== id || (job.generation !== null && job.generation !== generation)) return;
  switch (change.kind) {
    case "prepare":
      if (run.phase === "queued")
        return { ...job, generation, run: { ...run, phase: "preparing", startedAt: now } };
      break;
    case "capture":
      if (run.phase === "preparing") return { ...job, run: { ...run, phase: "capturing" } };
      break;
    case "resume":
      if (run.phase === "capturing" || (run.phase === "preparing" && "reason" in change.capture))
        return { ...job, run: { ...run, ...change.capture, phase: "resuming" } };
      break;
    case "finish": {
      if (run.phase !== "resuming" && !(run.phase === "failed" && run.recoveryRequired)) return;
      const { id, acceptedAt, startedAt, capturedAt, reason } = run;
      const completed = { id, acceptedAt, startedAt, finishedAt: now };
      if (change.recovered && capturedAt !== undefined)
        return { ...job, run: { ...completed, capturedAt, phase: "succeeded" } };
      const failure = {
        ...completed,
        ...(capturedAt === undefined ? {} : { capturedAt }),
        phase: "failed" as const,
        reason: reason ?? "service_resume_failed",
        recoveryRequired: !change.recovered,
      };
      return { ...job, run: failure };
    }
  }
}
