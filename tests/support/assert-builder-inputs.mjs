import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const privatePaths = [
  "cms/.lace/cloudflare-operator.env",
  "cms/worker/.dev.vars",
  "cms/worker/.dev.vars.staging",
  "cms/.lace/tls/cert.pem",
  "cms/.wrangler/state/test",
  "cms/.lace-env-stale/prepared",
  "cms/.lace/.env.restore.local",
  "cms/backup.env",
  "cms/.lace/data/database.sqlite-wal",
];

export const privateMarker = "synthetic-private-builder-fixture";
export const examplePath = "cms/worker/.dev.vars.example";

export async function assertBuildInputs(root, phase) {
  const { workspaceValue } = await import("lace-build-workspace-fixture");
  const mounts = readFileSync("/proc/self/mountinfo", "utf8").split("\n");
  const publication = mounts.some((line) => / \/cache /u.test(line));
  for (const mount of ["/source", "/output", "/run/docker.sock", "/var/run/docker.sock"]) {
    if (mounts.some((line) => line.split(" ")[4] === mount)) throw new Error("Unexpected mount");
  }
  for (const path of [
    "/source/package.json",
    "/output/current",
    "/run/lace-publication/pending",
    "/run/lace-preview/pending",
    ...privatePaths.map((name) => join(root, name)),
  ]) {
    if (existsSync(path)) throw new Error("Unexpected accessible file");
  }
  for (const key of [
    "LACE_BUILDER_SECRET",
    "LACE_PREVIEW_BUILDER_SECRET",
    "LACE_PREVIEW_RUNNER_SECRET",
  ]) {
    if (process.env[key] !== undefined) throw new Error("Unexpected credential");
  }
  if (process.getuid() !== 1000 || Boolean(process.env.LACE_BUILD_TOKEN) !== publication)
    throw new Error("Unexpected job identity or build credential");
  if (
    readFileSync(join(root, examplePath), "utf8") !== "safe-example\n" ||
    workspaceValue !== "workspace fixture"
  )
    throw new Error("Build lost a regular project input");
  const installed = join(root, "fixture-install-ok");
  if (phase === "install") writeFileSync(installed, "ok");
  else if (readFileSync(installed, "utf8") !== "ok") throw new Error("Install check did not run");
}

if (process.argv[2] === "install") {
  await assertBuildInputs(process.cwd(), "install");
  // The host can observe and interrupt a running preview install.
  if (!process.env.LACE_BUILD_TOKEN) await new Promise((resolve) => setTimeout(resolve, 750));
}
