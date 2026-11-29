import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runReleaseAcceptance, runReleaseHarness } from "../scripts/release-acceptance.mjs";
import { acquireArtifactLock, assertArtifactIdle } from "../scripts/release-lock.mjs";
import { lifecycleFixture } from "./release-lifecycle-fixture.mjs";

test("the release worker rejects observe-only publication visibility before executing stages", () => {
  const result = () =>
    execFileSync(process.execPath, ["scripts/generated-project-acceptance.mjs", "release"], {
      env: { ...process.env, LACE_VISIBILITY_OBSERVE: "1" },
      stdio: "pipe",
    });
  expect(result).toThrow("The full acceptance cannot run with LACE_VISIBILITY_OBSERVE=1");
});

async function withRepository(work) {
  const root = await mkdtemp(join(tmpdir(), "lace-release-harness-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const write = (file, contents) => writeFile(join(root, file), contents);
  try {
    await mkdir(join(root, "scripts"));
    await mkdir(join(root, "tests"));
    await write(".gitignore", "dist/\n");
    await write("vitest.verification.config.mjs", "committed config");
    await write("tests/fixture.txt", "committed fixture");
    await write(
      "scripts/generated-project-acceptance.mjs",
      `import { readFileSync, existsSync, writeFileSync } from "node:fs";
      writeFileSync(process.argv[6], JSON.stringify({
        inventory: { directory: process.argv[4], source: { revision: "a".repeat(40) } },
        result: {
          fixture: readFileSync("tests/fixture.txt", "utf8"),
          config: readFileSync("vitest.verification.config.mjs", "utf8"),
          prebuilt: existsSync("dist/probe.mjs"),
        },
      }));
      if (existsSync("simulate-cleanup-failure")) process.exitCode = 1;`,
    );
    git("init", "--quiet");
    git("add", "--all");
    git("-c", "user.name=Lace", "-c", "user.email=fixture@lace.test", "commit", "-qm", "harness");
    await work({ root, git, write });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test.each(["unstaged", "staged", "untracked"])(
  "a clean release harness refuses %s source changes before preparation",
  (change) =>
    withRepository(async ({ root, git, write }) => {
      await write(
        change === "untracked" ? "tests/new-fixture.txt" : "vitest.verification.config.mjs",
        "modified config",
      );
      if (change === "staged") git("add", "vitest.verification.config.mjs");
      await expect(
        runReleaseHarness(root, "/candidate", () => {
          throw new Error("unexpected preparation");
        }),
      ).rejects.toThrow("requires a clean Git revision");
    }),
);

test("release executes only the selected commit and retains the independent artifact source", () =>
  withRepository(async ({ root, git, write }) => {
    const revision = git("rev-parse", "HEAD");
    await mkdir(join(root, "dist"));
    await write("dist/probe.mjs", "poisoned output");
    const report = await runReleaseHarness(root, "/candidate", async () => {
      await write("tests/fixture.txt", "later fixture");
      await write("vitest.verification.config.mjs", "later config");
      git("add", "--all");
      git("-c", "user.name=Lace", "-c", "user.email=fixture@lace.test", "commit", "-qm", "later");
    });
    expect(git("rev-parse", "HEAD")).not.toBe(revision);
    expect(report).toEqual({
      harnessRevision: revision,
      inventory: { directory: "/candidate", source: { revision: "a".repeat(40) } },
      result: { fixture: "committed fixture", config: "committed config", prebuilt: false },
    });
  }));

test("acceptance refuses existing receipts and held locks and closes without a receipt after child cleanup failure", () =>
  withRepository(async ({ root }) => {
    const fixture = await lifecycleFixture();
    try {
      const { directory } = fixture;
      const receiptPath = join(directory, "acceptance.json");
      const original = await readFile(receiptPath);
      await expect(runReleaseAcceptance(root, directory)).rejects.toThrow(
        "Acceptance already saved",
      );
      expect(await readFile(receiptPath)).toEqual(original);
      await rm(receiptPath);
      const unlock = await acquireArtifactLock(directory, "test-publication");
      try {
        await expect(runReleaseAcceptance(root, directory)).rejects.toThrow("already active");
      } finally {
        await unlock();
      }
      await expect(
        runReleaseAcceptance(root, directory, (snapshot) =>
          writeFile(join(snapshot, "simulate-cleanup-failure"), ""),
        ),
      ).rejects.toThrow("failed (1)");
      await expect(readFile(receiptPath)).rejects.toThrow("ENOENT");
      await assertArtifactIdle(directory);
    } finally {
      await fixture.cleanup();
    }
  }));
