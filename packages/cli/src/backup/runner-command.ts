import { EXIT } from "../shared/core.js";
import { createCloudflareRunner } from "./runner-cloudflare.js";
import { createComposeRunner } from "./runner-compose.js";
import { readRunnerConfig, type RunnerOptions } from "./runner-config.js";
import { openRunnerJournal } from "./runner-journal.js";
import { superviseBackups } from "./runner.js";

export async function runBackupRunner(options: RunnerOptions): Promise<number> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGTERM", cancel);
  process.once("SIGINT", cancel);
  try {
    const config = await readRunnerConfig(options.config, controller.signal);
    const journal = await openRunnerJournal(config.stateDirectory);
    try {
      const adapter =
        config.target === "node"
          ? await createComposeRunner(config, journal)
          : await createCloudflareRunner(config, journal);
      try {
        await superviseBackups(config, journal, adapter, controller.signal, options.recoverRun);
      } finally {
        await adapter.close();
      }
    } finally {
      journal.close();
    }
    return EXIT.OK;
  } finally {
    process.removeListener("SIGTERM", cancel);
    process.removeListener("SIGINT", cancel);
  }
}
