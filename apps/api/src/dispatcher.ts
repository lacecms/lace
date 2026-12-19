import { createNodeRuntime, parseNodeRuntimeSettings } from "@lacecms/platform-node";
import { startMaintenance } from "./dispatch/dispatcher-loop.js";
import { loadProjectConfig } from "./config/project-config.js";

async function main(): Promise<void> {
  const settings = parseNodeRuntimeSettings(process.env);
  const config = await loadProjectConfig();
  let uncertain = false;
  const runtime = createNodeRuntime({
    config,
    settings,
    ...(process.env.LACE_BACKUP_DRAIN === "true" && {
      onUncertainWrite: () => {
        uncertain = true;
      },
    }),
  });
  await runtime.maintainOAuth();
  await runtime.maintainOperations();
  await runtime.verifyStorage();
  const loop = startMaintenance(
    {
      duties: [
        () => runtime.buildDispatcher.runOnce(1),
        runtime.advancePublicationGroups,
        runtime.advanceTrashGroups,
        runtime.maintainTrash,
        runtime.maintainOAuth,
        runtime.maintainOperations,
        () => runtime.deletionDispatcher.runOnce(),
        runtime.maintainThumbnails,
      ],
      onError: () => console.error("Lace dispatch cycle failed."),
    },
    settings.scheduleProcessingEnabled ? runtime.pollPublicationSchedule : undefined,
  );
  const close = async () => {
    await loop.close();
    runtime.close();
    if (uncertain) process.exitCode = 1;
  };
  process.once("SIGINT", () => void close());
  process.once("SIGTERM", () => void close());
}

void main();
