import {
  createNodeRuntime,
  nodeBackupCoordinator,
  parseNodeRuntimeSettings,
} from "@lacecms/platform-node";
import { startNodeServer } from "./server/node-server.js";
import { loadProjectConfig } from "./config/project-config.js";
import { createNodeAdminAssets } from "./server/admin-assets.js";
import { RequestDrain } from "./server/request-drain.js";

async function main(): Promise<void> {
  const settings = parseNodeRuntimeSettings(process.env);
  const config = await loadProjectConfig();
  const backupSocket = process.env.LACE_BACKUP_SOCKET;
  const drain = backupSocket ? new RequestDrain() : undefined;
  let uncertain = false;
  const runtime = createNodeRuntime({
    adminAssets: createNodeAdminAssets(process.env.LACE_ADMIN_DIST ?? "/opt/lace/admin"),
    ...(backupSocket ? { backupCoordinator: nodeBackupCoordinator(backupSocket) } : {}),
    ...(drain && {
      defer: (task: Promise<unknown>) => void drain.track(task),
      onUncertainWrite: () => {
        uncertain = true;
      },
    }),
    config,
    settings,
  });
  const server = await startNodeServer({
    dispatchMediaDeletions: false,
    runtime,
    settings,
    ...(drain && { drain }),
  });
  console.info(`Lace production API listening at ${server.url.href}`);
  const close = async () => {
    await server.close();
    runtime.close();
    if (uncertain) process.exitCode = 1;
  };
  process.once("SIGINT", () => void close());
  process.once("SIGTERM", () => void close());
}

void main();
