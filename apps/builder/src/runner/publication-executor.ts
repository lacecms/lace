import { lstat } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { prepareBuildCache } from "./cache.js";
import type { BuildJob, ExecutionStatus } from "./job.js";
import { runBuildProcess } from "./process.js";
import { regularDirectory } from "./result-tree.js";
import type { SiteOutputSettings } from "./settings.js";

export interface PublicationEnvironment extends SiteOutputSettings {
  readonly apiBaseUrl: string;
  readonly buildToken: string;
  readonly publicBaseUrl?: string;
  readonly cacheRoot?: string;
  readonly cacheLimitBytes?: number;
  readonly toolPath?: string;
}

export async function executePublication(
  job: Extract<BuildJob, { role: "publication" }>,
  settings: PublicationEnvironment,
  signal: AbortSignal,
): Promise<{
  status: Exclude<ExecutionStatus, "preview_configuration_unavailable">;
  output?: string;
}> {
  const { project, siteDirectory, outputDirectory, targetVersion } = job;
  const tool = settings.toolPath ?? "pnpm";
  const cache = settings.cacheRoot
    ? await prepareBuildCache(settings.cacheRoot, settings.cacheLimitBytes)
    : undefined;
  const env = {
    PATH: process.env.PATH,
    HOME: dirname(project),
    PNPM_HOME: process.env.PNPM_HOME,
    ASTRO_TELEMETRY_DISABLED: "1",
    npm_config_manage_package_manager_versions: "false",
    LACE_SITE_DATA_MODE: "live",
    LACE_API_BASE_URL: settings.apiBaseUrl,
    LACE_BUILD_TOKEN: settings.buildToken,
    LACE_EXPECTED_PUBLISHED_VERSION: String(targetVersion),
    LACE_PUBLIC_BASE_URL: settings.publicBaseUrl,
    LACE_BUILD_SITE_URL: settings.siteUrl,
    LACE_SITE_INDEXING: settings.siteIndexing,
  };
  const run = (phase: "install" | "build", args: string[]) =>
    runBuildProcess({
      executable: tool,
      args,
      cwd: project,
      env,
      signal: AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]),
      phase,
      processGroup: false,
      waitForPipes: false,
    });
  const install = await run("install", [
    "install",
    "--frozen-lockfile",
    ...(cache ? ["--store-dir", cache.storeDirectory] : []),
  ]);
  if (!install.success) return { status: "install_failed" };
  const modules = join(project, siteDirectory, "node_modules");
  try {
    await lstat(join(modules, "astro"));
  } catch {
    return { status: "source_invalid" };
  }
  await cache?.link(modules);
  const build = await run("build", [
    "--dir",
    siteDirectory,
    "exec",
    "astro",
    "build",
    "--outDir",
    outputDirectory,
  ]);
  try {
    if (!build.success) throw new Error();
    const output = await regularDirectory(project, posix.join(siteDirectory, outputDirectory));
    if (!(await lstat(join(output, "index.html"))).isFile()) throw new Error();
    return { status: "succeeded", output };
  } catch {
    await cache?.dropAstro();
    return { status: "build_failed" };
  }
}
