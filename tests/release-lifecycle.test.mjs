import { expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lifecycleFixture } from "./release-lifecycle-fixture.mjs";
import {
  acquireArtifactLock,
  assertArtifactIdle,
  withArtifactLock,
} from "../scripts/release-lock.mjs";
import { verifyPublishedInventory } from "../scripts/release-verify-published.mjs";
import { cleanRelease } from "../scripts/release-clean.mjs";
import {
  importAcceptance,
  persistAcceptance,
  validateAcceptance,
} from "../scripts/release-evidence.mjs";
import {
  releaseBody,
  finalizeGithub,
  parseLifecycleArguments,
  publicAssets,
  githubClient,
  tool,
} from "../scripts/release-github.mjs";

const use = async (work, options) => {
  const f = await lifecycleFixture(options);
  try {
    await work(f);
  } finally {
    await f.cleanup();
  }
};
const ops = (f) => ({
  github: f.github,
  published: (inventory, directory) => verifyPublishedInventory(inventory, directory, f.operations),
});

test("shared lock prevents collisions, aliases and releases on failure without preview writes", () =>
  use(async (f) => {
    await assertArtifactIdle(f.directory);
    await expect(readFile(join(f.root, ".release-artifacts/.locks/no-file"))).rejects.toThrow();
    const release = await acquireArtifactLock(f.directory, "acceptance");
    await symlink(f.directory, join(f.root, "alias"));
    await expect(acquireArtifactLock(join(f.root, "alias"), "clean")).rejects.toThrow("active");
    await expect(assertArtifactIdle(f.directory)).rejects.toThrow("active");
    await release();
    await expect(
      withArtifactLock(f.directory, "test", () => {
        throw new Error("failure");
      }),
    ).rejects.toThrow("failure");
    await assertArtifactIdle(f.directory);
  }));

test("complete public verification ignores next but rejects subsets, missing versions and image changes", () =>
  use(async (f) => {
    const verified = await verifyPublishedInventory(f.inventory, f.directory, f.operations);
    expect(verified.npm.items).toHaveLength(f.inventory.release.packages.length);
    expect(verified.images.items).toHaveLength(2);
    await expect(
      verifyPublishedInventory(
        { ...f.inventory, packages: f.inventory.packages.slice(1) },
        f.directory,
        f.operations,
      ),
    ).rejects.toThrow("Complete");
    await expect(
      verifyPublishedInventory(f.inventory, f.directory, {
        ...f.operations,
        lookupPackage: async () => ({ tags: {} }),
      }),
    ).rejects.toThrow("Missing published package");
    await expect(
      verifyPublishedInventory(f.inventory, f.directory, {
        ...f.operations,
        lookupPackage: async () => {
          throw new Error("401");
        },
      }),
    ).rejects.toThrow("401");
    f.remote.delete(f.inventory.images[0].coordinate);
    await expect(verifyPublishedInventory(f.inventory, f.directory, f.operations)).rejects.toThrow(
      "Missing published image",
    );
  }));

test("acceptance persists only on complete success and legacy import preserves bytes", async () => {
  const f = await lifecycleFixture({ historicalVersion: "0.1.0-rc5" });
  try {
    const receipt = join(f.root, "receipt.json");
    const original = await readFile(join(f.directory, "acceptance.json"));
    expect(JSON.parse(original)).toMatchObject({
      schemaVersion: 1,
      acceptance: { journeys: ["node", "cloudflare"] },
    });
    await writeFile(receipt, original);
    await rm(join(f.directory, "acceptance.json"));
    expect(await importAcceptance({ directory: f.directory, receipt })).toMatchObject({
      action: "would-import",
    });
    await expect(readFile(join(f.directory, "acceptance.json"))).rejects.toThrow();
    await importAcceptance({ directory: f.directory, receipt, apply: true });
    expect(await readFile(join(f.directory, "acceptance.json"))).toEqual(original);
    expect(await importAcceptance({ directory: f.directory, receipt, apply: true })).toMatchObject({
      action: "already-imported",
    });
    const report = JSON.parse(original);
    report.acceptance.source.revision = "e".repeat(40);
    await writeFile(receipt, JSON.stringify(report));
    await expect(
      importAcceptance({ directory: f.directory, receipt, apply: true }),
    ).rejects.toThrow("identity");
    await rm(join(f.directory, "acceptance.json"));
    await expect(
      persistAcceptance(f.directory, {
        inventorySha256: f.inventorySha256,
        harnessRevision: f.harnessRevision,
        result: { ...f.result, result: "failed" },
      }),
    ).rejects.toThrow("Acceptance");
    await expect(readFile(join(f.directory, "acceptance.json"))).rejects.toThrow();
    report.acceptance.source = f.inventory.source;
    report.password = "private";
    expect(() => validateAcceptance(report, f.inventory, report.inventorySha256)).toThrow();
  } finally {
    await f.cleanup();
  }
});

test("version 1 stable evidence requires both exact 1.0.0 upgrades and matching restores", () =>
  use(
    async (f) => {
      const original = JSON.parse(await readFile(join(f.directory, "acceptance.json")));
      expect(original.schemaVersion).toBe(1);
      expect(validateAcceptance(original, f.inventory, original.inventorySha256)).toEqual(original);
      const invalid = [
        (report) => delete report.acceptance.stableUpgrades.cloudflareLocal,
        (report) => (report.acceptance.stableUpgrades.node.sourceRevision = "0".repeat(40)),
        (report) => (report.acceptance.stableUpgrades.node.migrationsApplied = 1),
        (report) =>
          (report.acceptance.stableUpgrades.node.upgradedLedgerFingerprint = "0".repeat(64)),
        (report) =>
          (report.acceptance.stableUpgrades.node.restoredSchemaFingerprint = "0".repeat(64)),
        (report) =>
          (report.acceptance.stableUpgrades.cloudflareLocal.restoredOutput = "0".repeat(64)),
        (report) => (report.acceptance.stableUpgrades.node.originalMediaSha256 = "e".repeat(64)),
      ];
      for (const mutate of invalid) {
        const report = structuredClone(original);
        mutate(report);
        expect(() => validateAcceptance(report, f.inventory, original.inventorySha256)).toThrow(
          "Incomplete 1.0.0 upgrade and restore evidence",
        );
      }
    },
    { historicalVersion: "1.1.0" },
  ));

test("the historical 1.0.0 receipt still requires both RC5 restores", async () => {
  const f = await lifecycleFixture({ historicalVersion: "1.0.0" });
  try {
    const report = JSON.parse(await readFile(join(f.directory, "acceptance.json")));
    expect(validateAcceptance(report, f.inventory, report.inventorySha256)).toEqual(report);
    report.acceptance.rc5Cutovers.cloudflareLocal.restoredFingerprint = "0".repeat(64);
    expect(() => validateAcceptance(report, f.inventory, report.inventorySha256)).toThrow("RC5");
  } finally {
    await f.cleanup();
  }
});

test("a published version 1 receipt survives verification and interrupted cleanup", async () => {
  const f = await lifecycleFixture({ historicalVersion: "1.0.0" });
  try {
    const original = await readFile(join(f.directory, "acceptance.json"));
    const publication = await ops(f).published(f.inventory, f.directory);
    const assets = await publicAssets(f.directory, f.inventory, publication);
    expect(assets["acceptance.json"]).toEqual(original);
    const release = await f.github.create("v1.0.0", f.inventory.source.revision, f.body, false);
    for (const [name, bytes] of Object.entries(assets)) await f.github.upload(release, name, bytes);
    await f.github.publish();
    const mutations = [...f.mutations];
    const options = { directory: f.directory, root: f.root };
    await expect(finalizeGithub(options, ops(f))).resolves.toMatchObject({
      action: "would-finalize",
    });
    expect(f.mutations).toEqual(mutations);
    const cleanup = { github: f.github, registry: f.operations };
    const receiptAsset = release.assets.find(({ name }) => name === "acceptance.json");
    f.assetBytes.set(receiptAsset.id, Buffer.concat([original, Buffer.from(" ")]));
    await expect(cleanRelease({ ...options, apply: true }, cleanup)).rejects.toThrow(
      "bytes conflict",
    );
    f.assetBytes.set(receiptAsset.id, original);
    let removals = 0;
    await expect(
      cleanRelease(
        { ...options, apply: true },
        {
          ...cleanup,
          remove: async (path) => {
            if (++removals === 2) throw new Error("interrupted after the first archive");
            await rm(path, { recursive: true, force: true });
          },
        },
      ),
    ).rejects.toThrow("Cleanup interrupted");
    await expect(cleanRelease({ ...options, apply: true }, cleanup)).resolves.toMatchObject({
      action: "cleaned",
    });
    expect(await f.github.download(receiptAsset)).toEqual(original);
  } finally {
    await f.cleanup();
  }
});

test("a new or draft release requires version 2 before any GitHub writes", () =>
  use(
    async (f) => {
      const options = { directory: f.directory, root: f.root };
      const diagnostic = "New releases require acceptance receipt version 2";
      const checkGate = async () => {
        await expect(finalizeGithub(options, ops(f))).resolves.toMatchObject({
          action: "blocked",
          unmetPrerequisites: [diagnostic],
        });
        await expect(finalizeGithub({ ...options, apply: true }, ops(f))).rejects.toThrow(
          diagnostic,
        );
      };
      await checkGate();
      expect(f.mutations).toEqual([]);
      await f.github.create("v1.1.0", f.inventory.source.revision, f.body, false);
      await checkGate();
      expect(f.mutations).toEqual(["create"]);
    },
    { historicalVersion: "1.1.0" },
  ));

test("notes select one entry, normalize links and command arguments default to preview", () => {
  const text = "## 1.0.0-alpha.1\n\n- Change [guide](docs/guide.md).\n\n## 0.9.0\n\n- Old.\n";
  expect(releaseBody(text, "1.0.0-alpha.1", "lacecms/lace", "a".repeat(40))).toContain(
    "/blob/" + "a".repeat(40) + "/docs/guide.md",
  );
  expect(() => releaseBody(text + text, "1.0.0-alpha.1", "lacecms/lace", "a")).toThrow("duplicate");
  expect(() => releaseBody(text, "absent", "lacecms/lace", "a")).toThrow("Missing");
  expect(parseLifecycleArguments(["--artifacts", "/tmp/a"])).toMatchObject({
    apply: false,
    evidence: [],
  });
  for (const args of [
    [],
    ["--artifacts", "--apply"],
    ["--artifacts", "a", "--apply", "--apply"],
    ["--artifacts", "a", "--force"],
  ])
    expect(() => parseLifecycleArguments(args)).toThrow();
});

test("GitHub preview makes no mutations; apply publishes verified assets and reruns idempotently", () =>
  use(async (f) => {
    const options = { root: f.root, directory: f.directory };
    expect(await finalizeGithub(options, ops(f))).toMatchObject({
      action: "would-finalize",
      body: f.body,
    });
    expect(f.mutations).toEqual([]);
    const receipt = await finalizeGithub({ ...options, apply: true }, ops(f));
    expect(receipt.source).toEqual(f.inventory.source);
    expect(Object.keys(receipt.assets)).toHaveLength(4);
    expect(f.release.draft).toBe(false);
    const before = f.mutations.length;
    await finalizeGithub({ ...options, apply: true }, ops(f));
    expect(f.mutations).toHaveLength(before);
    // A later docs HEAD must not rewrite immutable links in release descriptions.
    f.github.context = async () => ({
      notesRevision: "f".repeat(40),
      committedChangelog: f.changelog,
    });
    await finalizeGithub({ ...options, apply: true }, ops(f));
    expect(f.mutations).toHaveLength(before);
  }));

test("GitHub refuses mismatched tags, unpublished source, unreviewed notes and public evidence leaks", () =>
  use(async (f) => {
    const options = { root: f.root, directory: f.directory, apply: true };
    f.tag = "e".repeat(40);
    await expect(finalizeGithub(options, ops(f))).rejects.toThrow("tag points");
    f.tag = null;
    const original = f.github.commit;
    f.github.commit = async () => {
      throw new Error("remote commit missing");
    };
    await expect(finalizeGithub(options, ops(f))).rejects.toThrow("remote commit");
    f.github.commit = original;
    await writeFile(join(f.root, "CHANGELOG.md"), f.changelog + "unreviewed");
    await expect(finalizeGithub(options, ops(f))).rejects.toThrow("Commit reviewed");
    await writeFile(join(f.root, "CHANGELOG.md"), f.changelog);
    const inventory = { ...f.inventory, secret: "private" };
    await expect(
      finalizeGithub(options, { ...ops(f), verify: async () => inventory }),
    ).rejects.toThrow("Non-public");
    expect(f.mutations).toEqual([]);
  }));

test("interrupted uploads resume a matching draft; conflicting assets are never replaced", () =>
  use(async (f) => {
    const options = { root: f.root, directory: f.directory, apply: true };
    const upload = f.github.upload;
    f.github.upload = async (...args) => {
      if (args[1] === "acceptance.json") throw new Error("interrupted upload");
      return upload(...args);
    };
    await expect(finalizeGithub(options, ops(f))).rejects.toThrow("interrupted upload");
    expect(f.release.draft).toBe(true);
    expect(f.release.assets).toHaveLength(1);
    f.github.upload = upload;
    await finalizeGithub(options, ops(f));
    expect(f.mutations.filter((value) => value === "create")).toHaveLength(1);
    f.assetBytes.set(f.release.assets[0].id, Buffer.from("changed"));
    await expect(finalizeGithub(options, ops(f))).rejects.toThrow("bytes conflict");
  }));

test("gh adapter uses structured stdin and publishes prerelease without latest", async () => {
  const calls = [];
  const client = githubClient("lacecms/lace", async (tool, args, input) => {
    calls.push({ tool, args, input });
    return Buffer.from("{}");
  });
  await client.create("v1.0.0-alpha.1", "a".repeat(40), "Short notes\n\n- Important change.", true);
  await client.publish({ id: 1 }, true);
  expect(JSON.parse(calls[0].input)).toMatchObject({
    draft: true,
    prerelease: true,
    make_latest: "false",
  });
  expect(JSON.parse(calls[1].input)).toMatchObject({
    draft: false,
    prerelease: true,
    make_latest: "false",
  });
  expect(calls[0].args).toContain("--input");
  await client.publish({ id: 2 }, false);
  expect(JSON.parse(calls[2].input)).toMatchObject({
    draft: false,
    prerelease: false,
    make_latest: "true",
  });
});

test("GitHub preview reports unavailable prerequisites without creating a release", () =>
  use(async (f) => {
    const report = await finalizeGithub(
      { root: f.root, directory: f.directory },
      {
        ...ops(f),
        published: async () => {
          throw new Error("publication incomplete");
        },
      },
    );
    expect(report).toMatchObject({
      action: "blocked",
      unmetPrerequisites: ["publication incomplete"],
    });
    expect(f.mutations).toEqual([]);
  }));

test("untracked changelog is an actionable local prerequisite in preview and apply", () =>
  use(async (f) => {
    const command = (name, args, input) => {
      expect(name).toBe("git");
      return tool(name, ["-C", f.root, ...args], input);
    };
    const client = githubClient("lacecms/lace", command);
    expect(await client.context()).toMatchObject({ committedChangelog: f.changelog });
    execFileSync("git", ["-C", f.root, "rm", "--cached", "CHANGELOG.md"]);
    execFileSync("git", ["-C", f.root, "commit", "-m", "fixture without notes"]);
    f.github.context = client.context;
    const options = { root: f.root, directory: f.directory };
    const report = await finalizeGithub(options, ops(f));
    expect(report.action).toBe("blocked");
    expect(report.unmetPrerequisites[0]).toContain("Commit reviewed CHANGELOG.md");
    expect(report.unmetPrerequisites[0]).toContain("absent from HEAD");
    expect(report.unmetPrerequisites[0]).not.toContain("authentication");
    await expect(finalizeGithub({ ...options, apply: true }, ops(f))).rejects.toThrow(
      "Commit reviewed CHANGELOG.md",
    );
    expect(f.mutations).toEqual([]);
    expect(await readFile(join(f.root, "CHANGELOG.md"), "utf8")).toBe(f.changelog);
  }));

test("local git failures do not suggest remote authentication", async () => {
  await expect(tool("git", ["show", "HEAD:lace-missing-file-for-diagnostic-test"])).rejects.toThrow(
    "Local git show failed (128); check repository state and revision availability",
  );
});

test("a tag changed during asset upload is refused before publication", () =>
  use(async (f) => {
    const upload = f.github.upload;
    f.github.upload = async (...args) => {
      const result = await upload(...args);
      f.tag = "e".repeat(40);
      return result;
    };
    await expect(
      finalizeGithub({ root: f.root, directory: f.directory, apply: true }, ops(f)),
    ).rejects.toThrow("tag changed");
    expect(f.release.draft).toBe(true);
    expect(f.mutations).not.toContain("publish");
  }));

test("anonymous GHCR verification checks manifest bytes and refuses private or malformed coordinates", async () => {
  const { inspectPublicImage } = await import("../scripts/release-verify-published.mjs");
  const { createHash } = await import("node:crypto");
  const original = globalThis.fetch;
  const body = JSON.stringify({ schemaVersion: 2, config: { digest: `sha256:${"a".repeat(64)}` } });
  const digest = `sha256:${createHash("sha256").update(body).digest("hex")}`;
  try {
    globalThis.fetch = async (url) =>
      String(url).includes("/token?")
        ? Response.json({ token: "public-test-token" })
        : new Response(body, { headers: { "docker-content-digest": digest } });
    expect(await inspectPublicImage(`ghcr.io/lacecms/api@${digest}`)).toMatchObject({ digest });
    await expect(
      inspectPublicImage(`ghcr.io/lacecms/api@sha256:${"b".repeat(64)}`),
    ).rejects.toThrow("digest mismatch");
    globalThis.fetch = async () => new Response(null, { status: 401 });
    await expect(inspectPublicImage("ghcr.io/lacecms/api:0.1.0-alpha.6")).rejects.toThrow(
      "unavailable",
    );
    await expect(inspectPublicImage("https://private.invalid/image")).rejects.toThrow(
      "Unsupported",
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("gh upload uses a temporary allowlisted filename without clobber and removes its local file", async () => {
  let uploadedPath;
  const client = githubClient("lacecms/lace", async (name, args) => {
    expect(name).toBe("gh");
    expect(args.slice(0, 3)).toEqual(["release", "upload", "v0.1.0-alpha.6"]);
    expect(args).not.toContain("--clobber");
    uploadedPath = args[3];
    expect(await readFile(uploadedPath, "utf8")).toBe('{"public":true}');
    return Buffer.from("");
  });
  await client.upload(
    { tag_name: "v0.1.0-alpha.6" },
    "inventory.json",
    Buffer.from('{"public":true}'),
  );
  await expect(readFile(uploadedPath)).rejects.toThrow();
});

test("publication verification refuses a different source, changed generator and duplicate platform", () =>
  use(async (f) => {
    const { inventory, directory, operations } = f;
    const published = await verifyPublishedInventory(inventory, directory, operations);
    const changed = structuredClone(inventory);
    changed.source.revision = "e".repeat(40);
    await expect(publicAssets(directory, changed, published)).rejects.toThrow("identity");
    const partial = structuredClone(inventory);
    partial.images[2].platform = partial.images[0].platform;
    await expect(verifyPublishedInventory(partial, directory, operations)).rejects.toThrow(
      "platform",
    );
    const generator = inventory.packages.find((item) => item.name === "create-lace");
    await writeFile(join(directory, generator.file), "substituted archive");
    await expect(verifyPublishedInventory(inventory, directory, operations)).rejects.toThrow(
      "Published archive differs",
    );
  }));

test("the 1.2.2 record preserves the tagged public asset digests and complete local coverage", async () => {
  const record = JSON.parse(
    await readFile(new URL("../release/published-1.2.2.json", import.meta.url)),
  );
  expect(record.sourceRevision).toBe("9fe487f372783b2c6e773e8221e0c235d943c6d8");
  expect(record.generatorSha256).toBe(
    "b83914bd1639517ce4e416e9ac3b6ee334e22dea42ea38574b3398f1b80ca79b",
  );
  expect(record.inventorySha256).toBe(record.assets["inventory.json"].sha256);
  expect(
    Object.fromEntries(Object.entries(record.assets).map(([name, asset]) => [name, asset.sha256])),
  ).toEqual({
    "acceptance.json": "0ad63021ca88b3e1d0941935fd54f2755a2271234ca54a67c3206033b0942b74",
    "inventory.json": "83d6bdd04260d70bbd1530222c9f506de818733e28304a4e6cfe8947ed395760",
    "publication-images.json": "ae6091d95a62f8573658589aa52f0b95d2703b2005b2cd75b7afdb1bd93b1705",
    "publication-npm.json": "960a0309dc81738a0d0ab52b2b496e4b7e101262c35fb0f7243f51200f6f92fc",
  });
  expect(Object.keys(record.npm)).toHaveLength(16);
  for (const kind of ["api", "builder"])
    expect(Object.keys(record.images[kind].platforms).sort()).toEqual(["amd64", "arm64"]);
  expect(record.acceptance).toMatchObject({
    journeyCount: 32,
    imageSmokePlatforms: ["linux/amd64", "linux/arm64"],
  });
});
