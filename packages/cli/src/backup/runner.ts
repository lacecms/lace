import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { BackupJob, BackupTransition } from "@lacecms/application";
import { manifestDigest, readManifest } from "./archive.js";
import { selectedRelease } from "./database.js";
import { BackupFailure } from "./failure.js";
import { sha256Pattern } from "./payload.js";
import type { RunnerConfig } from "./runner-config.js";
import type { RunnerJournal } from "./runner-journal.js";

export interface RunnerClaim {
  readonly id: string;
  readonly generation: string;
}

export interface RunnerControl {
  latest(signal: AbortSignal): Promise<BackupJob | null>;
  heartbeat(ready: boolean, signal: AbortSignal): Promise<void>;
  transition(claim: RunnerClaim, change: BackupTransition, signal: AbortSignal): Promise<boolean>;
}

export interface RunnerAdapter {
  readonly control: RunnerControl;
  available(signal: AbortSignal): Promise<boolean>;
  prepare(claim: RunnerClaim, signal: AbortSignal): Promise<void>;
  capture(claim: RunnerClaim, output: string, signal: AbortSignal): Promise<string>;
  settled(claim: RunnerClaim, signal: AbortSignal): Promise<boolean>;
  resume(claim: RunnerClaim, signal: AbortSignal, operatorConfirmed: boolean): Promise<boolean>;
  close(): Promise<void>;
}

interface PendingCheckpoint {
  readonly claim: RunnerClaim;
  readonly stage: "preparing" | "capturing";
}
type Checkpoint =
  | PendingCheckpoint
  | {
      readonly claim: RunnerClaim;
      readonly stage: "verified";
      readonly proof: string;
    };

const checkpointKey = "capture";
const io = (seconds: number) => AbortSignal.timeout(seconds * 1_000);

async function verifyCapture(
  output: string,
  proof: string,
  config: RunnerConfig,
  signal: AbortSignal,
) {
  if (!sha256Pattern.test(proof)) throw new Error("Invalid backup result.");
  const manifest = await readManifest(output, signal);
  if (
    manifest.source.kind !== config.target ||
    manifest.release !== (await selectedRelease()) ||
    manifestDigest(manifest) !== proof
  )
    throw new Error("Invalid backup result.");
  return Date.parse(manifest.completedAt);
}

export async function runNextBackup(
  config: RunnerConfig,
  journal: RunnerJournal,
  adapter: RunnerAdapter,
  signal: AbortSignal,
  recoverRun?: string,
): Promise<boolean> {
  const job = await adapter.control.latest(io(config.preflightSeconds));
  if (
    job === null ||
    job.run.phase === "succeeded" ||
    (job.run.phase === "failed" && !job.run.recoveryRequired)
  )
    return false;
  if (recoverRun !== undefined && job.run.id !== recoverRun) return false;
  if (job.run.phase === "queued" && signal.aborted) return false;
  const firstRun = job.run.phase === "queued" && recoverRun === undefined;
  let checkpoint = journal.read<Checkpoint>(checkpointKey);
  if (firstRun) {
    const claim = { id: job.run.id, generation: randomUUID() };
    checkpoint = { claim, stage: "preparing" };
    journal.write(checkpointKey, checkpoint);
    if (
      !(await adapter.control.transition(claim, { kind: "prepare" }, io(config.preflightSeconds)))
    )
      return false;
    console.info(
      JSON.stringify({ component: "backup-runner", runId: claim.id, phase: "preparing" }),
    );
  }
  if (
    !checkpoint ||
    checkpoint.claim.id !== job.run.id ||
    (!firstRun && checkpoint.claim.generation !== job.generation)
  )
    return false;
  const { claim } = checkpoint;
  let cause: "preflight_failed" | "writer_drain_failed" | "capture_failed" | "interrupted" =
    "interrupted";
  let capturedAt = "capturedAt" in job.run ? job.run.capturedAt : undefined;
  const output = join(config.archiveDirectory, claim.id);
  if (checkpoint.stage === "verified" && job.run.phase === "capturing") {
    capturedAt = await verifyCapture(
      output,
      checkpoint.proof,
      config,
      io(config.preflightSeconds),
    ).catch(() => undefined);
  }
  if (firstRun) {
    try {
      cause = "preflight_failed";
      if (!(await adapter.available(io(config.preflightSeconds))))
        throw new Error("Backup preflight failed.");
      cause = "writer_drain_failed";
      await adapter.prepare(claim, AbortSignal.any([signal, io(config.drainSeconds)]));
      cause = "capture_failed";
      const captureSignal = AbortSignal.any([signal, io(config.captureSeconds)]);
      captureSignal.throwIfAborted();
      if (
        !(await adapter.control.transition(claim, { kind: "capture" }, io(config.preflightSeconds)))
      )
        throw new Error("The capture claim changed.");
      journal.write(checkpointKey, { claim, stage: "capturing" } satisfies Checkpoint);
      const proof = await adapter.capture(claim, output, captureSignal);
      const verifiedAt = await verifyCapture(output, proof, config, captureSignal);
      journal.write(checkpointKey, { claim, stage: "verified", proof } satisfies Checkpoint);
      capturedAt = verifiedAt;
    } catch {
      if (signal.aborted) cause = "interrupted";
    }
  }
  const timeout = () => io(config.preflightSeconds);
  if (firstRun || job.run.phase === "preparing" || job.run.phase === "capturing") {
    const changed = await adapter.control.transition(
      claim,
      { kind: "resume", capture: capturedAt === undefined ? { reason: cause } : { capturedAt } },
      timeout(),
    );
    if (!changed) return false;
  }
  let recovered = false;
  try {
    if (recoverRun !== undefined || (await adapter.settled(claim, timeout())))
      recovered = await adapter.resume(claim, io(config.drainSeconds), recoverRun !== undefined);
  } catch {
    recovered = false;
  }
  if (job.run.phase === "failed" && !recovered) return false;
  const recorded = await adapter.control.transition(
    claim,
    { kind: "finish", recovered },
    timeout(),
  );
  if (recorded)
    console.info(
      JSON.stringify({
        component: "backup-runner",
        runId: claim.id,
        phase: recovered && capturedAt !== undefined ? "succeeded" : "failed",
        ...(capturedAt === undefined && { reason: cause }),
        recoveryRequired: !recovered,
      }),
    );
  return recovered && recorded;
}

export async function superviseBackups(
  config: RunnerConfig,
  journal: RunnerJournal,
  adapter: RunnerAdapter,
  signal: AbortSignal,
  recoverRun?: string,
): Promise<void> {
  if (recoverRun !== undefined) {
    if (!(await runNextBackup(config, journal, adapter, signal, recoverRun)))
      throw new BackupFailure(
        "runner-recovery-incomplete",
        "Verify and reconcile the recorded maintenance run.",
      );
    return;
  }
  try {
    while (!signal.aborted) {
      try {
        const probe = io(config.preflightSeconds);
        await adapter.control.heartbeat(
          await adapter.available(probe),
          io(config.preflightSeconds),
        );
        await runNextBackup(config, journal, adapter, signal);
      } catch {
        console.error("Managed backup runner could not reconcile its current state.");
      }
      await delay(2_000, undefined, { signal }).catch(() => undefined);
    }
  } finally {
    await adapter.control.heartbeat(false, io(config.preflightSeconds)).catch(() => undefined);
  }
}
