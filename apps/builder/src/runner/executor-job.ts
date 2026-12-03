import { join } from "node:path";
import { executionStatuses } from "./guard.js";
import { runBuildProcess } from "./process.js";
import { executePublication } from "./publication-executor.js";
import { parseSiteOutputSettings } from "./settings.js";

export async function runExecutorJob(): Promise<number> {
  const role = process.env.LACE_EXECUTOR_ROLE;
  const siteDirectory = process.env.LACE_EXECUTOR_SITE;
  const outputDirectory = process.env.LACE_EXECUTOR_OUTPUT;
  const abort = new AbortController().signal;
  if (!siteDirectory || !outputDirectory) return 125;
  const project = join(process.cwd(), "project");
  if (role === "publication") {
    const { LACE_API_BASE_URL: apiBaseUrl, LACE_BUILD_TOKEN: buildToken } = process.env;
    if (!apiBaseUrl || !buildToken) return 2;
    const status = await executePublication(
      {
        role,
        project,
        siteDirectory,
        outputDirectory,
        targetVersion: Number(process.env.LACE_EXECUTOR_VERSION),
      },
      {
        ...parseSiteOutputSettings(process.env),
        apiBaseUrl,
        buildToken,
        ...(process.env.LACE_PUBLIC_BASE_URL && {
          publicBaseUrl: process.env.LACE_PUBLIC_BASE_URL,
        }),
        ...(process.env.LACE_EXECUTOR_CACHE && { cacheRoot: "/cache" }),
      },
      abort,
    );
    return executionStatuses.indexOf(status.status);
  }
  if (role !== "preview") return 125;
  const env = {
    PATH: process.env.PATH,
    HOME: process.cwd(),
    ASTRO_TELEMETRY_DISABLED: "1",
    npm_config_manage_package_manager_versions: "false",
  };
  const install = await runBuildProcess({
    executable: "pnpm",
    args: ["install", "--frozen-lockfile"],
    cwd: project,
    env,
    signal: abort,
    phase: "install",
    processGroup: false,
    waitForPipes: false,
  });
  if (!install.success) return executionStatuses.indexOf("install_failed");
  const render = await runBuildProcess({
    executable: "pnpm",
    args: ["--dir", siteDirectory, "exec", "astro", "build"],
    cwd: project,
    env: { ...env, LACE_PREVIEW_INPUT_FILE: join(process.cwd(), "input/input.json") },
    signal: abort,
    phase: "render",
    processGroup: false,
    waitForPipes: false,
  });
  return executionStatuses.indexOf(render.success ? "succeeded" : "build_failed");
}
