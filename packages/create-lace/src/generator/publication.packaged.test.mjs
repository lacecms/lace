import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { generateProject, runCli } from "../../dist/index.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal();
  return {
    ...fs,
    mkdir: vi.fn(fs.mkdir),
    open: vi.fn(fs.open),
    rm: vi.fn(fs.rm),
    writeFile: vi.fn(fs.writeFile),
  };
});

const fs = await vi.importActual("node:fs/promises");
let parent;
let target;

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "lace-publication-"));
  target = join(parent, "cms");
  await mkdir(target);
});

afterEach(async () => {
  vi.resetAllMocks();
  await fs.rm(parent, { recursive: true, force: true });
});

async function init() {
  const stdout = [];
  const stderr = [];
  const code = await runCli(
    ["init", ".", "--starter"],
    target,
    { write: (text) => stdout.push(text) },
    { write: (text) => stderr.push(text) },
  );
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

async function findStage() {
  const names = (await readdir(parent)).filter((name) => name.startsWith(".cms.lace-stage-"));
  expect(names).toHaveLength(1);
  return join(parent, names[0]);
}

test.each(["file", "symlink"])("leaves a competing %s at a generated file path", async (kind) => {
  const occupied = join(target, "package.json");
  const external = join(parent, "outside.json");
  await writeFile(external, "outside content");
  vi.mocked(open).mockImplementation(async (path, flags) => {
    if (path === occupied) {
      if (kind === "file") await writeFile(path, "competing file");
      else await symlink(external, path);
    }
    return fs.open(path, flags);
  });

  await expect(generateProject({ target })).rejects.toThrow(`Could not publish ${occupied}`);

  expect((await lstat(occupied)).isSymbolicLink()).toBe(kind === "symlink");
  expect(await readFile(occupied, "utf8")).toBe(
    kind === "file" ? "competing file" : "outside content",
  );
  expect(await readFile(external, "utf8")).toBe("outside content");
  await expect(lstat(join(target, ".lace/manifest.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test.each(["directory", "symlink"])("does not add files inside a competing %s", async (kind) => {
  const occupied = join(target, "site");
  const external = join(parent, "outside");
  await mkdir(external);
  await writeFile(join(external, "keep.txt"), "outside content");
  vi.mocked(mkdir).mockImplementation(async (path, options) => {
    if (path === occupied) {
      if (kind === "directory") {
        await fs.mkdir(path);
        await writeFile(join(path, "keep.txt"), "competing directory");
      } else {
        await symlink(external, path, "dir");
      }
    }
    return fs.mkdir(path, options);
  });

  await expect(generateProject({ target })).rejects.toThrow(occupied);

  expect((await lstat(occupied)).isSymbolicLink()).toBe(kind === "symlink");
  expect(await readdir(occupied)).toEqual(["keep.txt"]);
  expect(await readFile(join(occupied, "keep.txt"), "utf8")).toBe(
    kind === "directory" ? "competing directory" : "outside content",
  );
  expect(await readdir(external)).toEqual(["keep.txt"]);
  await expect(lstat(join(target, ".lace/manifest.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test("only one of two staged initializers publishes into the same directory", async () => {
  const ready = Promise.withResolvers();
  let staged = 0;
  async function beforePublish() {
    staged += 1;
    if (staged === 2) ready.resolve();
    await ready.promise;
  }
  const results = await Promise.allSettled([
    generateProject({ target, beforePublish }),
    generateProject({ target, beforePublish, cloudflare: true, site: { mode: "none" } }),
  ]);

  const successes = results.filter((result) => result.status === "fulfilled");
  expect(successes).toHaveLength(1);
  const failure = results.find((result) => result.status === "rejected");
  expect(failure.reason.message).toMatch(/(?:unsupported entry: \.lace|EEXIST.*\.lace)/u);
  const winner = successes[0].value;
  const manifest = JSON.parse(await readFile(join(target, ".lace/manifest.json"), "utf8"));
  expect(manifest).toEqual(winner.manifest);
  const entries = await readdir(target);
  expect(entries.includes("site")).toBe(!winner.cloudflare);
  expect(entries.includes("worker")).toBe(winner.cloudflare);
  expect(await readdir(parent)).toEqual(["cms"]);
});

test.each(["stage write", "first destination creation"])(
  "a failure during %s leaves the existing tree alone and cleans the stage",
  async (operation) => {
    const readme = join(target, "README.md");
    const original = Buffer.from([0xff, 0x00, 0x42]);
    await writeFile(readme, original);
    const before = await lstat(target, { bigint: true });
    if (operation === "stage write") {
      vi.mocked(writeFile).mockImplementation(async (path, bytes, options) => {
        if (path.startsWith(join(parent, ".cms.lace-stage-"))) throw new Error("injected failure");
        return fs.writeFile(path, bytes, options);
      });
    } else {
      vi.mocked(mkdir).mockImplementation(async (path, options) => {
        if (path === join(target, ".lace")) throw new Error("injected failure");
        return fs.mkdir(path, options);
      });
    }

    const result = await init();

    expect(result).toEqual({
      code: 1,
      stdout: "",
      stderr: "Generation failed: injected failure\n",
    });
    expect((await lstat(target, { bigint: true })).ino).toBe(before.ino);
    expect(await readFile(readme)).toEqual(original);
    expect(await readdir(target)).toEqual(["README.md"]);
    expect(await readdir(parent)).toEqual(["cms"]);
  },
);

test("reports the partial tree and supports a retry after moving aside only the listed output", async () => {
  const readme = join(target, "README.md");
  const license = join(target, "LICENSE");
  const previous = Buffer.from([0xff, 0x00, 0x42]);
  const updated = Buffer.from([0xff, 0x00, 0x43]);
  const failedPath = join(target, "package.json");
  await writeFile(readme, previous);
  await writeFile(license, "license");
  vi.mocked(open).mockImplementation(async (path, flags) => {
    if (path === failedPath) {
      await writeFile(readme, updated);
      await writeFile(join(target, ".env.example"), "later edit to generated file");
      throw new Error("injected failure after earlier writes");
    }
    return fs.open(path, flags);
  });

  const result = await init();
  const stage = await findStage();

  expect(result.code).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain(`Could not publish ${failedPath}`);
  expect(result.stderr).toContain(
    `Partial output at ${target}. Staging directory retained at ${stage}.`,
  );
  expect(result.stderr).toContain("preserve any later edits");
  await expect(lstat(join(target, ".lace/manifest.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await readFile(readme)).toEqual(updated);
  expect(await readFile(license, "utf8")).toBe("license");
  expect(await readFile(join(stage, ".env.example"), "utf8")).not.toBe(
    "later edit to generated file",
  );

  const addedPaths = result.stderr
    .split("\n")
    .filter((line) => line.startsWith("  - "))
    .map((line) => line.slice(4));
  expect(addedPaths).toEqual(
    expect.arrayContaining([".lace", ".env.example", ".lace/upgrade-instructions.json"]),
  );
  expect(addedPaths).not.toContain("package.json");
  expect(addedPaths).not.toContain("README.md");
  expect(addedPaths).not.toContain("LICENSE");
  const recovered = join(parent, "recovered");
  for (const path of addedPaths.toReversed()) {
    const generated = join(target, path);
    if ((await lstat(generated)).isDirectory()) {
      await fs.rmdir(generated);
    } else {
      const destination = join(recovered, path);
      await mkdir(dirname(destination), { recursive: true });
      await fs.rename(generated, destination);
    }
  }
  expect(await readFile(join(recovered, ".env.example"), "utf8")).toBe(
    "later edit to generated file",
  );
  expect((await readdir(target)).sort()).toEqual(["LICENSE", "README.md"]);

  vi.mocked(open).mockReset();
  const retry = await init();

  expect(retry.code).toBe(0);
  expect(retry.stdout).toContain("Preserved existing README.md");
  expect(retry.stderr).toBe("");
  expect(await readFile(readme)).toEqual(updated);
  expect(await readFile(license, "utf8")).toBe("license");
  expect(
    JSON.parse(await readFile(join(target, ".lace/manifest.json"), "utf8")).files["README.md"],
  ).toEqual({ owner: "user" });
});

test.each(["package.json", ".lace/manifest.json"])(
  "reports a partially written %s without claiming success",
  async (relative) => {
    const destination = join(target, relative);
    const closed = new Set();
    vi.mocked(open).mockImplementation(async (path, flags) => {
      const handle = await fs.open(path, flags);
      return {
        async writeFile(bytes) {
          if (path !== destination) return handle.writeFile(bytes);
          await handle.writeFile(bytes.subarray(0, 3));
          throw new Error("injected write failure");
        },
        async close() {
          await handle.close();
          closed.add(path);
        },
      };
    });

    const result = await init();
    const stage = await findStage();

    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(`Could not publish ${destination}: injected write failure`);
    expect(result.stderr).toContain(`  - ${relative}\n`);
    const staged = await readFile(join(stage, relative));
    expect(staged.length).toBeGreaterThan(3);
    expect(await readFile(destination)).toEqual(staged.subarray(0, 3));
    expect(closed.has(destination)).toBe(true);

    const manifestPath = join(target, ".lace/manifest.json");
    if (destination === manifestPath) {
      const allWrites = vi.mocked(open).mock.calls.map(([path]) => path);
      expect(allWrites.at(-1)).toBe(manifestPath);
      expect([...closed]).toEqual(allWrites);
      expect(await readFile(join(target, "package.json"))).toEqual(
        await readFile(join(stage, "package.json")),
      );
    } else {
      await expect(lstat(manifestPath)).rejects.toMatchObject({ code: "ENOENT" });
    }
  },
);

test.each([false, true])("reports a stage cleanup failure (published=%s)", async (published) => {
  if (!published) {
    vi.mocked(mkdir).mockImplementation(async (path, options) => {
      if (path === join(target, ".lace")) throw new Error("cannot add files");
      return fs.mkdir(path, options);
    });
  }
  vi.mocked(rm).mockImplementation(async (path, options) => {
    if (path.startsWith(join(parent, ".cms.lace-stage-"))) throw new Error("cannot clean stage");
    return fs.rm(path, options);
  });

  const result = await init();
  const stage = await findStage();

  expect(result.stderr).toContain(
    `Staging directory remains at ${stage}. Inspect it before removal. Cleanup error: cannot clean stage`,
  );
  if (published) {
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Created Lace project");
    expect(await readFile(join(target, ".lace/manifest.json"))).toEqual(
      await readFile(join(stage, ".lace/manifest.json")),
    );
  } else {
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Generation failed: cannot add files");
    expect(await readdir(target)).toEqual([]);
  }
});
