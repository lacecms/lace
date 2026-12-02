import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { exchangeRoot } from "./runner/exchange.js";
import { serveExecutor } from "./runner/executor-server.js";
import { runExecutorJob } from "./runner/executor-job.js";
import { runGuarded } from "./runner/guard.js";
import { builderNamespaceIsSupervised } from "./runner/process.js";
import { parseSiteOutputSettings } from "./runner/settings.js";

if (process.argv[2] === "job") {
  process.exitCode = await runExecutorJob().catch(() => 3);
} else {
  const role = process.argv[2];
  if (
    process.getuid?.() !== 0 ||
    !builderNamespaceIsSupervised() ||
    (role !== "publication" && role !== "preview")
  )
    throw new Error("Builder executor requires a supervised private container.");

  const mounts = (await readFile("/proc/self/mountinfo", "utf8"))
    .trimEnd()
    .split("\n")
    .map((line) => line.split(" "));
  const system = mounts.find((mount) => mount[4] === "/");
  const temporary = mounts.find((mount) => mount[4] === "/tmp");
  if (
    !system?.[5]?.split(",").includes("ro") ||
    !temporary ||
    temporary[temporary.indexOf("-") + 1] !== "tmpfs"
  )
    throw new Error("Builder executor requires a read-only system and private temporary files.");

  const root = exchangeRoot(role);
  const permissions = await lstat(root);
  if (
    !permissions.isDirectory() ||
    permissions.uid !== 0 ||
    permissions.gid !== 2000 ||
    (permissions.mode & 0o007) !== 0
  )
    throw new Error("Builder executor requires a private job volume.");
  const workRoot = "/executor-work";
  await mkdir(workRoot, { recursive: true, mode: 0o711 });
  for (const entry of await readdir(workRoot)) {
    if (/^job-[A-Za-z0-9]{6}$/u.test(entry))
      await rm(join(workRoot, entry), { recursive: true, force: true });
  }
  const enabled = role === "publication" || process.env.LACE_PREVIEW_ENABLED === "true";
  if (role === "publication") parseSiteOutputSettings(process.env);
  await serveExecutor(role, enabled, root, workRoot, (settings, work, signal) =>
    runGuarded(
      fileURLToPath(new URL("./executor.js", import.meta.url)),
      work,
      {
        PATH: process.env.PATH,
        LACE_EXECUTOR_ROLE: role,
        LACE_EXECUTOR_SITE: settings.siteDirectory,
        LACE_EXECUTOR_OUTPUT: settings.outputDirectory,
        ...(role === "publication" && {
          LACE_EXECUTOR_VERSION: String(settings.targetVersion),
          LACE_API_BASE_URL: process.env.LACE_API_BASE_URL,
          LACE_BUILD_TOKEN: process.env.LACE_BUILD_TOKEN,
          LACE_PUBLIC_BASE_URL: process.env.LACE_PUBLIC_BASE_URL,
          LACE_BUILD_SITE_URL: process.env.LACE_BUILD_SITE_URL,
          LACE_SITE_INDEXING: process.env.LACE_SITE_INDEXING,
          LACE_EXECUTOR_CACHE: process.env.LACE_EXECUTOR_CACHE,
        }),
      },
      signal,
    ),
  );
}
