import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { configurePackedWorkspace, packedSitePolicy } from "../scripts/acceptance-pnpm.mjs";

const execute = promisify(execFile);
const run = async (_stage, command, args, options) =>
  (await execute(command, args, options)).stdout;
const get = async (cwd, key) =>
  JSON.parse(
    await run("config", "pnpm", ["config", "get", key, "--location=project", "--json"], { cwd }),
  );

test("packed consumer setup merges existing pnpm settings and survives a second setup", async () => {
  const root = await mkdtemp(join(tmpdir(), "lace-acceptance-policy-"));
  try {
    async function workspace(name, yaml) {
      const dir = join(root, name);
      await mkdir(dir);
      await writeFile(join(dir, "package.json"), '{"private":true}\n');
      await writeFile(join(dir, "pnpm-workspace.yaml"), yaml);
      return dir;
    }
    const harness = await workspace(
      "harness",
      "minimumReleaseAgeExclude: [shared@1, approved@2]\n",
    );
    const consumer = await workspace(
      "consumer",
      [
        "packages: [site]",
        "allowBuilds: { esbuild: true }",
        "minimumReleaseAgeExclude: [installed@1, shared@1]",
        "overrides:",
        "  other: 2.0.0",
        "  '@lacecms/db': 1.2.0",
        "",
      ].join("\n"),
    );
    const replacements = [
      ["@lacecms/db", "file:.lace/db.tgz"],
      ["@lacecms/cli>@lacecms/sdk", "file:.lace/sdk.tgz"],
    ];
    const expectedOverrides = { other: "2.0.0", ...Object.fromEntries(replacements) };
    const expectedExclusions = ["installed@1", "shared@1", "approved@2"];
    await configurePackedWorkspace(run, harness, consumer, replacements);
    const file = join(consumer, "pnpm-workspace.yaml");
    const first = await readFile(file, "utf8");
    await configurePackedWorkspace(run, harness, consumer, replacements);
    expect(await readFile(file, "utf8")).toBe(first);
    expect(await get(consumer, "packages")).toEqual(["site"]);
    expect(await get(consumer, "allowBuilds")).toEqual({ esbuild: true });

    const standalone = await workspace("standalone", await packedSitePolicy(run, consumer));
    for (const dir of [consumer, standalone]) {
      expect(await get(dir, "overrides")).toEqual(expectedOverrides);
      expect(await get(dir, "minimumReleaseAgeExclude")).toEqual(expectedExclusions);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
