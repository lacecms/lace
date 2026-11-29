import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boundedProcess } from "../doctor/doctor-io.js";
import { BackupFailure } from "./failure.js";
import type { BackupTarget } from "./target.js";

type RemoteTarget = Extract<BackupTarget, { d1: unknown }>;

export async function transferD1(
  target: RemoteTarget,
  file: string,
  verb: "export" | "import",
  signal: AbortSignal,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "lace-d1-backup-"));
  try {
    if (target.wrangler === undefined) throw new Error("Wrangler is required for this operation.");
    const { accountId, databaseId } = target.identity.database;
    const config = join(directory, "wrangler.json");
    await writeFile(
      config,
      JSON.stringify({
        account_id: accountId,
        d1_databases: [{ binding: "DB", database_id: databaseId }],
      }),
      { flag: "wx", mode: 0o600 },
    );
    await boundedProcess(
      target.wrangler,
      [
        "d1",
        verb === "export" ? "export" : "execute",
        "DB",
        "--remote",
        "--config",
        config,
        ...(verb === "export" ? ["--output", file] : ["--file", file, "--yes"]),
      ],
      directory,
      AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]),
      {
        PATH: process.env.PATH,
        CLOUDFLARE_ACCOUNT_ID: accountId,
        CLOUDFLARE_API_TOKEN: target.apiToken,
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
        XDG_CONFIG_HOME: directory,
        XDG_CACHE_HOME: directory,
        XDG_STATE_HOME: directory,
        WRANGLER_LOG_PATH: join(directory, "wrangler.log"),
      },
    );
    if (verb === "export") await chmod(file, 0o600);
  } catch {
    throw new BackupFailure(
      `d1-${verb}-failed`,
      "Check the selected D1 token permissions, pinned Wrangler and D1 export/import size and SQL limits.",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
