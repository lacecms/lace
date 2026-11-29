import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";
import { generateProject, TEMPLATE_VERSION } from "../../dist/index.js";

const exec = promisify(execFile);
const bin = fileURLToPath(new URL("../../dist/bin.js", import.meta.url));
let parent;
let target;

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "lace-in-place-"));
  target = join(parent, "cms");
  await mkdir(target);
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

async function identity(path) {
  const { dev, ino } = await lstat(path, { bigint: true });
  return { dev, ino };
}

async function readManifest() {
  return JSON.parse(await readFile(join(target, ".lace/manifest.json"), "utf8"));
}

function git(cwd, ...args) {
  return exec("git", ["-C", cwd, ...args]);
}

test.each(["init", "create", "bare"])("%s preserves an existing empty directory", async (form) => {
  const original = await identity(target);
  const args = {
    init: ["init", "."],
    create: ["create", "cms"],
    bare: ["cms"],
  };
  const { stdout, stderr } = await exec(process.execPath, [bin, ...args[form], "--starter"], {
    cwd: form === "init" ? target : parent,
  });

  expect(stdout).toContain("Created Lace project");
  expect(stderr).toBe("");
  expect(await identity(target)).toEqual(original);
  expect(await readdir(parent)).toEqual(["cms"]);
  const packageBytes = await readFile(join(target, "package.json"));
  expect(await readManifest()).toMatchObject({
    schemaVersion: 1,
    templateVersion: TEMPLATE_VERSION,
    site: { mode: "starter", path: "site" },
    files: {
      "README.md": { owner: "user" },
      "package.json": {
        owner: "managed",
        sha256: createHash("sha256").update(packageBytes).digest("hex"),
      },
    },
  });
  expect(await readFile(join(target, "README.md"), "utf8")).toContain("docs/lace-compose-dev.md");
});

test.each([false, true])(
  "preserves README and Git edits made after staging (cloudflare=%s)",
  async (cloudflare) => {
    const readme = join(target, "README.md");
    const license = join(target, "LICENSE");
    const gitDirectory = join(target, ".git");
    const original = Buffer.from([0xff, 0x00, 0x41]);
    const updated = Buffer.from([0xff, 0x00, 0x42, 0x0d, 0x0a]);
    await git(target, "init", "--quiet", "--template=");
    await git(target, "config", "--local", "lace.generation", "before");
    await writeFile(readme, original);
    await writeFile(license, "original license");
    const identities = await Promise.all([target, gitDirectory, readme].map(identity));

    const result = await generateProject({
      target,
      cloudflare,
      beforePublish: async () => {
        expect(await readFile(readme)).toEqual(original);
        const stageName = (await readdir(parent)).find((name) =>
          name.startsWith(".cms.lace-stage-"),
        );
        const stagedEntries = await readdir(join(parent, stageName));
        expect(
          stagedEntries.filter((entry) => [".git", "README.md", "LICENSE"].includes(entry)),
        ).toEqual([]);
        await writeFile(readme, updated);
        const replacement = join(parent, "license-replacement");
        await writeFile(replacement, "updated license");
        await rename(replacement, license);
        await git(target, "config", "--local", "lace.generation", "after");
      },
    });

    expect(await Promise.all([target, gitDirectory, readme].map(identity))).toEqual(identities);
    expect(await readFile(readme)).toEqual(updated);
    expect(await readFile(license, "utf8")).toBe("updated license");
    expect((await git(target, "config", "--local", "--get", "lace.generation")).stdout.trim()).toBe(
      "after",
    );
    expect(result.readmePreserved).toBe(true);
    const manifest = await readManifest();
    expect(manifest.files["README.md"]).toEqual({ owner: "user" });
    expect(manifest.files["worker/index.ts"] !== undefined).toBe(cloudflare);
    expect(await readdir(parent)).toEqual(["cms"]);
  },
);

test("leaves a Git worktree pointer and its metadata in place", async () => {
  const repository = join(parent, "repository");
  await mkdir(repository);
  await git(repository, "init", "--quiet", "--template=");
  await git(
    repository,
    "-c",
    "user.name=Lace Test",
    "-c",
    "user.email=lace@example.test",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "--allow-empty",
    "-m",
    "Initial commit",
  );
  await git(repository, "worktree", "add", "--quiet", "--detach", target);
  const pointer = join(target, ".git");
  const gitDirectory = (await git(target, "rev-parse", "--absolute-git-dir")).stdout.trim();
  const headPath = join(gitDirectory, "HEAD");
  const head = await readFile(headPath);
  const original = await readFile(pointer);
  const originalIdentity = await identity(pointer);

  await exec(process.execPath, [bin, "init", ".", "--no-site"], { cwd: target });

  expect(await identity(pointer)).toEqual(originalIdentity);
  expect(await readFile(pointer)).toEqual(original);
  expect(await readFile(headPath)).toEqual(head);
  expect((await git(target, "rev-parse", "HEAD")).stdout.trim()).toBe(head.toString().trim());
});

test("refuses a replacement target with the same allowed names", async () => {
  const saved = join(parent, "original-cms");
  await writeFile(join(target, "README.md"), "original directory");

  await expect(
    generateProject({
      target,
      beforePublish: async () => {
        await rename(target, saved);
        await mkdir(target);
        await writeFile(join(target, "README.md"), "replacement directory");
      },
    }),
  ).rejects.toThrow("Target changed while generation was in progress");

  expect(await readFile(join(target, "README.md"), "utf8")).toBe("replacement directory");
  expect(await readFile(join(saved, "README.md"), "utf8")).toBe("original directory");
  expect(await readdir(target)).toEqual(["README.md"]);
  expect(await readdir(saved)).toEqual(["README.md"]);
  expect((await readdir(parent)).sort()).toEqual(["cms", "original-cms"]);
});

test("refuses a change to the type of an allowed entry during staging", async () => {
  const gitPath = join(target, ".git");
  await mkdir(gitPath);
  await expect(
    generateProject({
      target,
      beforePublish: async () => {
        await rename(gitPath, join(parent, "original-git"));
        await writeFile(gitPath, "gitdir: ../original-git\n");
      },
    }),
  ).rejects.toThrow("Target changed while generation was in progress");
  expect(await readdir(target)).toEqual([".git"]);
  expect(await readFile(gitPath, "utf8")).toBe("gitdir: ../original-git\n");
});

test.each([
  {
    name: "notes.txt",
    create: (path) => writeFile(path, "user notes"),
    error: "unsupported entry",
  },
  { name: "README.md", create: mkdir, error: "unsupported type" },
  {
    name: "LICENSE",
    create: (path) => symlink(join(parent, "linked-file"), path),
    error: "symbolic link",
  },
])("refuses $name when it is an $error", async ({ name, create, error }) => {
  const entry = join(target, name);
  await create(entry);
  const original = await identity(entry);
  await expect(generateProject({ target })).rejects.toThrow(error);
  expect(await readdir(target)).toEqual([name]);
  expect(await identity(entry)).toEqual(original);
});
