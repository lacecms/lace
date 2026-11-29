import { lstat, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pinAcceptancePnpm } from "./acceptance-pnpm.mjs";
import { run, snapshotCommittedSource } from "./release-artifacts.mjs";
import { persistAcceptance } from "./release-evidence.mjs";
import { withArtifactLock } from "./release-lock.mjs";

const harnessEnv = {
  NODE_OPTIONS: undefined,
  NODE_PATH: undefined,
  COMPOSE_FILE: undefined,
  COMPOSE_ENV_FILES: undefined,
  LACE_API_IMAGE: undefined,
  LACE_BUILDER_IMAGE: undefined,
  LACE_VERIFY_EVIDENCE: undefined,
};

async function prepareHarness(snapshot, scratch) {
  await pinAcceptancePnpm(snapshot, scratch, (_stage, command, args, options) =>
    run(command, args, { ...options, capture: true, env: harnessEnv }),
  );
  console.info("Acceptance: install committed release harness");
  await run("pnpm", ["install", "--frozen-lockfile"], { cwd: snapshot, env: harnessEnv });
  console.info("Acceptance: build committed release harness");
  await run("pnpm", ["build", "--cache=local:w"], { cwd: snapshot, env: harnessEnv });
}

export async function runReleaseHarness(root, directory, prepare = prepareHarness) {
  const harnessRevision = await run("git", ["rev-parse", "HEAD"], { cwd: root, capture: true });
  if (
    await run("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: root,
      capture: true,
    })
  )
    throw new Error("Release acceptance requires a clean Git revision");

  const scratch = await mkdtemp(join(tmpdir(), "lace-release-harness-"));
  try {
    const snapshot = join(scratch, "source");
    const resultPath = join(scratch, "result.json");
    await snapshotCommittedSource(root, snapshot, harnessRevision);
    console.info(`Acceptance harness revision: ${harnessRevision}`);
    await prepare(snapshot, scratch);
    await run(
      process.execPath,
      [
        join(snapshot, "scripts/generated-project-acceptance.mjs"),
        "release",
        "--artifacts",
        directory,
        "--result",
        resultPath,
      ],
      { cwd: snapshot, env: harnessEnv },
    );
    return { ...JSON.parse(await readFile(resultPath, "utf8")), harnessRevision };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function runReleaseAcceptance(root, directory, prepare) {
  const artifacts = await realpath(directory);
  return withArtifactLock(artifacts, "acceptance", async () => {
    try {
      await lstat(join(artifacts, "acceptance.json"));
      throw new Error("Acceptance already saved; preserve it or select a separate prepared set");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const completed = await runReleaseHarness(root, artifacts, prepare);
    return persistAcceptance(artifacts, completed);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [flag, directory, ...extra] = process.argv.slice(2);
    if (flag !== "--artifacts" || !directory || directory.startsWith("--") || extra.length)
      throw new Error("release acceptance requires --artifacts <prepared-directory>");
    const report = await runReleaseAcceptance(
      resolve(import.meta.dirname, ".."),
      resolve(directory),
    );
    console.info(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
