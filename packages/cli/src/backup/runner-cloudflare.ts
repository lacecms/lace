import type { BackupJob } from "@lacecms/application";
import {
  backupCoordinatorBinding,
  backupRunnerPath,
  type WorkerBackupCommand,
} from "@lacecms/contracts";
import { setTimeout as delay } from "node:timers/promises";
import { boundedJson } from "../doctor/doctor-io.js";
import { isCliRecord } from "../shared/record.js";
import { createBackup } from "./create.js";
import { ManagedD1Export } from "./d1-export.js";
import { selectedRelease } from "./database.js";
import { canonicalJson } from "./payload.js";
import type { RunnerConfig } from "./runner-config.js";
import type { RunnerJournal } from "./runner-journal.js";
import type { RunnerAdapter, RunnerClaim } from "./runner.js";
import {
  databaseIdPattern,
  selectManagedRemoteBackupTarget,
  type RemoteIdentity,
} from "./target.js";

type Config = Extract<RunnerConfig, { target: "cloudflare-remote" }>;
interface RemoteCheckpoint {
  readonly claim: RunnerClaim;
  readonly target: RemoteIdentity;
  readonly version: string;
}

function failure(): never {
  throw new Error("The selected remote backup installation could not be verified.");
}

export async function createCloudflareRunner(
  config: Config,
  journal: RunnerJournal,
  request: typeof fetch = fetch,
): Promise<RunnerAdapter> {
  const release = await selectedRelease();
  const controlUrl = new URL(backupRunnerPath, config.origin);
  const key = "cloudflare-maintenance";
  const select = (signal: AbortSignal) =>
    selectManagedRemoteBackupTarget(config.operatorEnv, request, signal);
  const call = async <T>(action: WorkerBackupCommand, signal: AbortSignal, version?: string) => {
    const response = await request(controlUrl, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${config.runnerSecret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(action),
      signal,
    });
    const value = await boundedJson(response, signal);
    if (
      !response.ok ||
      !isCliRecord(value) ||
      value.release !== release ||
      typeof value.version !== "string" ||
      (version !== undefined && value.version !== version)
    )
      return failure();
    return value as { result: T; version: string };
  };
  const inspect = async (identity: RemoteIdentity, signal: AbortSignal) => {
    const base = `https://api.cloudflare.com/client/v4/accounts/${identity.database.accountId}/workers/scripts/${config.worker}`;
    const read = async (path: string) => {
      const response = await request(base + path, {
        headers: { authorization: `Bearer ${config.workerReadToken}` },
        redirect: "error",
        signal,
      });
      const value = await boundedJson(response, signal);
      if (
        !response.ok ||
        !isCliRecord(value) ||
        value.success !== true ||
        !isCliRecord(value.result)
      )
        return failure();
      return value.result;
    };
    const deployed = (await read("/deployments")).deployments;
    const latest: unknown = Array.isArray(deployed) ? deployed[0] : undefined;
    const versions: unknown = isCliRecord(latest) ? latest.versions : undefined;
    const version: unknown =
      Array.isArray(versions) && versions.length === 1 ? versions[0] : undefined;
    if (
      !isCliRecord(version) ||
      version.percentage !== 100 ||
      typeof version.version_id !== "string" ||
      !databaseIdPattern.test(version.version_id)
    )
      return failure();
    const deployedVersion = await read("/versions/" + version.version_id);
    if (deployedVersion.id !== version.version_id || !isCliRecord(deployedVersion.resources))
      return failure();
    const settings = deployedVersion.resources.bindings;
    const binding = (name: string) => {
      const matches = Array.isArray(settings)
        ? (settings.filter((value: unknown) => isCliRecord(value) && value.name === name) as Record<
            string,
            unknown
          >[])
        : [];
      if (matches.length !== 1) return failure();
      return matches[0]!;
    };
    const db = binding("DB");
    const media = binding("MEDIA");
    const coordinator = binding(backupCoordinatorBinding);
    if (
      db.type !== "d1" ||
      (db.database_id ?? db.id) !== identity.database.databaseId ||
      media.type !== "r2_bucket" ||
      media.bucket_name !== identity.bucket.name ||
      (media.jurisdiction ?? "default") !== identity.bucket.jurisdiction ||
      coordinator.type !== "durable_object_namespace" ||
      coordinator.class_name !== "LaceBackupCoordinator" ||
      (coordinator.script_name !== undefined && coordinator.script_name !== config.worker)
    )
      return failure();
    await call({ kind: "latest" }, signal, version.version_id);
    return version.version_id;
  };
  const checkpoint = (claim: RunnerClaim) => {
    const saved = journal.read<RemoteCheckpoint>(key);
    return saved?.claim.id === claim.id && saved.claim.generation === claim.generation
      ? saved
      : undefined;
  };
  const expected = async (claim: RunnerClaim, signal: AbortSignal) => {
    const saved = checkpoint(claim);
    const target = await select(signal);
    if (saved === undefined || canonicalJson(saved.target) !== canonicalJson(target.identity))
      return failure();
    return { saved, target };
  };
  const control = {
    latest: async (signal: AbortSignal) =>
      (await call<BackupJob | null>({ kind: "latest" }, signal)).result,
    heartbeat: async (ready: boolean, signal: AbortSignal) => {
      await call({ kind: "heartbeat", ready }, signal);
    },
    transition: async (
      claim: RunnerClaim,
      change: import("@lacecms/application").BackupTransition,
      signal: AbortSignal,
    ) =>
      (
        await call<boolean>(
          { kind: "transition", claim, change },
          signal,
          checkpoint(claim)?.version,
        )
      ).result === true,
  };
  return {
    control,
    async available(signal) {
      try {
        await inspect((await select(signal)).identity, signal);
        return true;
      } catch {
        return false;
      }
    },
    async prepare(claim, signal) {
      const target = await select(signal);
      const version = await inspect(target.identity, signal);
      journal.write(key, { claim, target: target.identity, version } satisfies RemoteCheckpoint);
      if (!(await call<boolean>({ kind: "close", ...claim }, signal, version)).result)
        return failure();
      while (!(await call<boolean>({ kind: "drained", ...claim }, signal, version)).result)
        await delay(500, undefined, { signal });
    },
    async capture(claim, output, signal) {
      const { saved, target } = await expected(claim, signal);
      if (
        (await inspect(target.identity, signal)) !== saved.version ||
        !(await call<boolean>({ kind: "drained", ...claim }, signal, saved.version)).result
      )
        return failure();
      const d1 = new ManagedD1Export(
        claim,
        target.identity.database,
        target.apiToken,
        journal,
        request,
      );
      const result = await createBackup(
        output,
        target,
        { phase: "target", affectedStores: [] },
        signal,
        (path, captureSignal) => d1.capture(path, captureSignal),
      );
      return result.backup;
    },
    async settled(claim, signal) {
      if (checkpoint(claim) === undefined) return true;
      const { target } = await expected(claim, signal);
      return new ManagedD1Export(
        claim,
        target.identity.database,
        target.apiToken,
        journal,
        request,
      ).settled(signal);
    },
    async resume(claim, signal, clearUnresolved) {
      const saved = checkpoint(claim);
      if (saved === undefined) return true;
      const { target } = await expected(claim, signal);
      if ((await inspect(target.identity, signal)) !== saved.version) return failure();
      const open = await call<boolean>(
        { kind: "open", ...claim, clearUnresolved },
        signal,
        saved.version,
      );
      if (!open.result) return false;
      const ready = await request(new URL("/health/ready", config.origin), {
        redirect: "error",
        signal,
      });
      await ready.body?.cancel();
      return ready.ok;
    },
    async close() {},
  };
}
