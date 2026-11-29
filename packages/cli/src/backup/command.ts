import { describeFailure } from "../diagnostics/diagnostics.js";
import { presentResult } from "../shared/cli.js";
import { EXIT } from "../shared/core.js";
import { canonicalDirectory } from "./archive.js";
import { createBackup } from "./create.js";
import { BackupFailure } from "./failure.js";
import type { BackupOptions } from "./options.js";
import type { BackupProgress } from "./progress.js";
import { planRestore } from "./restore-plan.js";
import { applyRestore } from "./restore.js";
import { selectBackupTarget } from "./target.js";

export async function runBackup(options: BackupOptions): Promise<number> {
  const operation = `backup ${options.verb}` as const;
  const progress: BackupProgress = { phase: "target", affectedStores: [] };
  const controller = new AbortController();
  const signal = controller.signal;
  const cancel = () => controller.abort();
  const selectTarget = () => selectBackupTarget(options, process.env, process.cwd(), fetch, signal);
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const target = await selectTarget();
    if (options.verb === "create") {
      const data = await createBackup(options.directory, target, progress, signal);
      console.info(
        presentResult(
          {
            ok: true,
            operation,
            code: "BACKUP_CREATED",
            phase: "created",
            message: `Verified backup ${data.backup} at ${JSON.stringify(data.directory)} for Lace ${data.release}.`,
            reason: "The database and original media were captured and verified.",
            nextAction:
              "Protect this backup as sensitive data and retain matching project source, configuration, lockfiles and credentials separately.",
            data,
          },
          options.json,
        ),
      );
      return EXIT.OK;
    }
    progress.phase = "plan";
    const directory = await canonicalDirectory(options.directory);
    if (options.confirmation === undefined) {
      const data = await planRestore(directory, target, signal);
      console.info(
        presentResult(
          {
            ok: true,
            code: "RESTORE_PLANNED",
            operation,
            phase: "planned",
            message: `Backup ${data.backup} for Lace ${data.release}.\nDestination ${JSON.stringify(data.destination)}\nConfirmation ${data.confirmTarget}`,
            reason: "Backup integrity, release and empty destination checks passed.",
            nextAction:
              "Keep the destination offline and exclusive and use --apply --confirm-target with this fingerprint.",
            data,
          },
          options.json,
        ),
      );
      return EXIT.OK;
    }
    const data = await applyRestore(
      directory,
      options.confirmation,
      target,
      selectTarget,
      progress,
      signal,
    );
    console.info(
      presentResult(
        {
          ok: true,
          operation,
          code: "RESTORE_VERIFIED",
          phase: "restored",
          message: `Restored and verified backup ${data.backup} for Lace ${data.release}.\nDestination ${JSON.stringify(data.destination)}`,
          reason: "The restored database ledger, catalog and original media passed readback.",
          nextAction:
            "Configure isolated origins and fresh credentials. Keep external hooks disabled, sign in again, check draft and published content and media, then rebuild the site if configured before switching traffic.",
          data,
        },
        options.json,
      ),
    );
    return EXIT.OK;
  } catch (error) {
    const { exitCode, ...failure } = describeFailure(error, operation, options.target);
    const { phase, directory, destination, affectedStores } = progress;
    const result = {
      ...failure,
      phase,
      ...(error instanceof BackupFailure
        ? { reason: error.reason, nextAction: error.nextAction }
        : {}),
      ...(directory === undefined
        ? {}
        : {
            message: `${failure.message} Incomplete backup at ${JSON.stringify(directory)}.`,
            data: { directory },
          }),
      ...(affectedStores.length === 0
        ? {}
        : {
            code: "OPERATION_FAILED",
            message: `Restore may be partial in ${affectedStores.join(" and ")}.`,
            nextAction:
              "Keep the destination offline. Preserve it for inspection and retry with fresh empty resources.",
            partial: true,
            data: { destination, affectedStores },
          }),
    };
    if (options.json) console.info(presentResult(result, true));
    else console.error(presentResult(result, false));
    return affectedStores.length ? EXIT.OPERATION : exitCode;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
}
