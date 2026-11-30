import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";

export async function pinAcceptancePnpm(workspace, temporaryRoot, run) {
  const { packageManager } = JSON.parse(await readFile(join(workspace, "package.json"), "utf8"));
  const version = /^pnpm@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(packageManager)?.[1];
  if (!version) throw new Error("Acceptance requires an exact workspace pnpm version");

  const tools = join(temporaryRoot, "tools");
  await mkdir(tools);
  await writeFile(
    join(tools, "package.json"),
    JSON.stringify({
      private: true,
      packageManager,
      scripts: { "pnpm-path": "node -p process.env.npm_execpath" },
    }),
  );
  const executable = (
    await run("resolve-pnpm", "pnpm", ["--silent", "run", "pnpm-path"], {
      cwd: tools,
    })
  ).trim();
  if (!isAbsolute(executable)) throw new Error(`Could not resolve pnpm ${version} executable`);
  await symlink(executable, join(tools, "pnpm"));

  // Put the exact executable on PATH so nested scripts and Workers use it too.
  process.env.PATH = [tools, process.env.PATH].filter(Boolean).join(delimiter);
  process.env.npm_config_manage_package_manager_versions = "false";
  const actual = (await run("verify-pnpm", "pnpm", ["--version"], { cwd: tools })).trim();
  if (actual !== version) throw new Error(`Acceptance requires pnpm ${version}, found ${actual}`);
  console.info(`Acceptance uses pnpm ${actual}`);
}

async function projectSetting(run, project, name) {
  const output = await run(
    `read-${name}`,
    "pnpm",
    ["config", "get", name, "--location=project", "--json"],
    { cwd: project },
  );
  return JSON.parse(output);
}

export async function configurePackedWorkspace(run, workspace, project, overrides) {
  const currentOverrides = await projectSetting(run, project, "overrides");
  const existing = await projectSetting(run, project, "minimumReleaseAgeExclude");
  const approved = await projectSetting(run, workspace, "minimumReleaseAgeExclude");
  const exclusions = [...new Set([...(existing ?? []), ...(approved ?? [])])];
  const set = (name, value) =>
    run(
      `write-${name}`,
      "pnpm",
      ["config", "set", name, JSON.stringify(value), "--location=project", "--json"],
      { cwd: project },
    );

  await set("overrides", { ...currentOverrides, ...Object.fromEntries(overrides) });
  if (exclusions.length) await set("minimumReleaseAgeExclude", exclusions);
}

// Independent sites share the packed dependency policy with their CMS, but
// select their own workspace packages and allowed build scripts.
export async function packedSitePolicy(run, project) {
  const overrides = await projectSetting(run, project, "overrides");
  const exclusions = await projectSetting(run, project, "minimumReleaseAgeExclude");
  return (
    `overrides: ${JSON.stringify(overrides ?? {})}\n` +
    (exclusions?.length ? `minimumReleaseAgeExclude: ${JSON.stringify(exclusions)}\n` : "")
  );
}
