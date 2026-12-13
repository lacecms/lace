import {
  cleanupUpgradeProjects,
  runStableUpgrades,
  verifyUnchangedMigrationState,
} from "../scripts/journeys/stable-upgrade.mjs";
import { resolveUpgradePolicy } from "../scripts/release-upgrade-policy.mjs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { hashBytes, validateAcceptance } from "../scripts/release-evidence.mjs";
import { lifecycleFixture } from "./release-lifecycle-fixture.mjs";

async function successor(work) {
  const f = await lifecycleFixture();
  try {
    const { root, directory } = f;
    const save = async (path, data) => writeFile(join(root, path), JSON.stringify(data));
    await cp(new URL("../release", import.meta.url), join(root, "release"), { recursive: true });
    const origin = JSON.parse(await readFile(join(root, "release/published-1.2.2.json")));
    const version = "1.2.3";
    const templateVersion = "0.57.0";
    const inventory = JSON.parse(JSON.stringify(f.inventory).replaceAll("1.2.2", version));
    const release = inventory.release;
    release.templateVersion = templateVersion;
    release.publishedVersions.push(origin.version);
    const report = JSON.parse(await readFile(join(directory, "acceptance.json")));
    Object.assign(report.acceptance, {
      version,
      templateVersion,
      packages: inventory.packages,
      images: inventory.images.filter((item) => item.platform === report.consumerPlatform),
    });
    for (const proof of Object.values(report.acceptance.stableUpgrades)) {
      Object.assign(proof, {
        sourceRevision: origin.sourceRevision,
        generatorSha256: origin.generatorSha256,
        originImages: origin.images,
      });
    }
    const digest = hashBytes(JSON.stringify(inventory));
    report.inventorySha256 = digest;
    const validate = (receipt) => validateAcceptance(receipt, inventory, digest, root);
    const provenance = {
      generator: "create-lace@" + origin.version,
      templateVersion: origin.templateVersion,
      sourceRevision: origin.sourceRevision,
      registryIntegrity: origin.npm["create-lace"],
      archiveSha256: origin.generatorSha256,
    };
    await save("release/alpha.json", release);
    await save("release/upgrade-origin.json", provenance);
    const fixtures = "tests/fixtures/template-" + origin.templateVersion;
    await mkdir(join(root, fixtures), { recursive: true });
    for (const variant of ["default", "cloudflare"])
      await save(fixtures + "/" + variant + ".json", {
        provenance,
        files: {
          ".lace/manifest.json": JSON.stringify({
            templateVersion: origin.templateVersion,
            files: { "package.json": { owner: "managed", sha256: hashBytes("fixture") } },
          }),
          "package.json": "fixture",
          ...(variant === "cloudflare" ? { "worker/wrangler.jsonc": "{}" } : {}),
        },
      });
    const policy = { [version]: { origin: origin.version, templateVersion, migrations: [] } };
    await save("release/upgrade-policy.json", policy);
    await work({
      root,
      directory,
      report,
      release,
      validate,
      policy,
      save,
      provenance,
      fixtures,
      origin,
    });
  } finally {
    await f.cleanup();
  }
}

test("an unlisted stable successor cannot qualify on common journeys alone", () =>
  successor(async ({ report, validate, save }) => {
    await save("release/upgrade-policy.json", {});
    delete report.acceptance.stableUpgrades;
    expect(() => validate(report)).toThrow("1.2.3");
  }));

test("resolution binds the successor to the selected origin, both fixtures and a supported migration policy", () =>
  successor(async ({ root, release, policy, save, provenance, fixtures, origin }) => {
    const resolve = (changes = {}) => resolveUpgradePolicy({ ...release, ...changes }, root);
    expect(resolve()).toMatchObject({
      version: "1.2.3",
      origin: "1.2.2",
      migrations: [],
      provenance,
    });
    for (const change of [
      { version: "1.2.4" },
      { channel: "next" },
      { generatorVersion: "1.2.2" },
      { templateVersion: "0.56.0" },
      { publishedVersions: [] },
    ])
      expect(() => resolve(change)).toThrow("upgrade policy");
    for (const change of [
      { migrations: ["0008"] },
      { origin: "1.2.1" },
      { templateVersion: "0.56.0" },
    ]) {
      await save("release/upgrade-policy.json", {
        [release.version]: { ...policy[release.version], ...change },
      });
      expect(() => resolve()).toThrow("1.2.3");
    }
    await save("release/upgrade-policy.json", policy);
    for (const key of Object.keys(provenance)) {
      await save("release/upgrade-origin.json", { ...provenance, [key]: "stale" });
      expect(() => resolve()).toThrow("origin provenance");
    }
    await save("release/upgrade-origin.json", provenance);
    for (const variant of ["default", "cloudflare"]) {
      const path = fixtures + "/" + variant + ".json";
      const fixture = JSON.parse(await readFile(join(root, path)));
      await save(path, { ...fixture, provenance: {} });
      expect(() => resolve()).toThrow(variant + " fixture provenance");
      await save(path, { ...fixture, files: { ...fixture.files, "package.json": "changed" } });
      expect(() => resolve()).toThrow("package.json");
      await save(path, fixture);
    }
    const record = "release/published-1.2.2.json";
    await save(record, { ...origin, generatorSha256: "f".repeat(64) });
    expect(() => resolve()).toThrow("origin provenance");
    await rm(join(root, record));
    expect(() => resolve()).toThrow("1.2.3");
  }));

test("full stable acceptance runs both upgrades and stops on a failed or skipped runtime", () =>
  successor(async ({ root, release, report, directory }) => {
    const calls = [];
    const run = (phase, selected, journey) =>
      runStableUpgrades(phase, selected, root, { workspace: root }, journey);
    const journey = async (_, kind, ops, policy) => {
      expect(policy.version).toBe(release.version);
      calls.push(kind);
      return report.acceptance.stableUpgrades[kind === "node" ? kind : "cloudflareLocal"];
    };
    expect(await run("release-mcp", release, journey)).toEqual({});
    expect(
      await run(
        "release",
        { ...release, version: "1.2.3-rc1", generatorVersion: "1.2.3-rc1", channel: "next" },
        journey,
      ),
    ).toEqual({});
    expect(calls).toEqual([]);
    expect(await run("release", release, journey)).toEqual(report.acceptance.stableUpgrades);
    expect(calls).toEqual(["node", "cloudflare"]);
    const path = join(directory, "acceptance.json");
    await rm(path);
    for (const runtime of ["node", "cloudflare"])
      for (const failure of ["skip", "upgrade", "cleanup"]) {
        await expect(
          run("release", release, async (...args) => {
            if (args[1] !== runtime) return journey(...args);
            if (failure === "skip") return;
            if (failure === "cleanup")
              return cleanupUpgradeProjects(["original", "stable", "restored"], async (dir) => {
                if (dir === "stable") throw new Error("cleanup failed");
              });
            throw new Error(failure);
          }),
        ).rejects.toThrow(
          "failed for " +
            runtime +
            (failure === "cleanup" ? ": Stable upgrade cleanup failed" : ""),
        );
        await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
      }
  }));

test.each([true, false])(
  "migration equality checks the complete chain and both populated states (D1 %s)",
  (edge) => {
    const chain = [{ tag: "0008_future", when: 42, hash: "abc" }];
    const before = {
      state: "populated",
      schema: "original",
      ledger: [edge ? { name: "0008_future.sql" } : { created_at: 42, hash: "abc" }],
    };
    const check = (first, repeat) =>
      verifyUnchangedMigrationState(before, first, repeat, chain, edge);
    check(before, before);
    for (const change of [{ state: "lost" }, { schema: "changed" }, { ledger: [] }]) {
      expect(() => check({ ...before, ...change }, before)).toThrow("First migration");
      expect(() => check(before, { ...before, ...change })).toThrow("Repeated migration");
    }
    chain[0] = { tag: "other", when: 5, hash: "different" };
    expect(() => check(before, before)).toThrow();
  },
);

test("successor receipts bind both upgrades and recovery to the reviewed policy", () =>
  successor(async ({ validate, report, root, release, save }) => {
    expect(validate(report)).toBe(report);
    const wrongMedia = structuredClone(report);
    wrongMedia.acceptance.stableUpgrades.cloudflareLocal.originalMediaSha256 = "0".repeat(64);
    expect(() => validate(wrongMedia)).toThrow("cloudflareLocal");
    const downgrade = { ...report, schemaVersion: 1 };
    expect(() => validate(downgrade)).toThrow("version 2");
    for (const runtime of ["node", "cloudflareLocal"]) {
      const missing = structuredClone(report);
      delete missing.acceptance.stableUpgrades[runtime];
      expect(() => validate(missing)).toThrow(runtime);
      for (const changes of [
        { sourceRevision: "f".repeat(40) },
        { generatorSha256: "f".repeat(64) },
        { originImages: {} },
        { restoredFingerprint: undefined },
        { upgradedFingerprint: "b".repeat(64) },
        { upgradedSchemaFingerprint: "f".repeat(64) },
        { restoredSchemaFingerprint: undefined },
        { upgradedLedgerFingerprint: "a".repeat(64) },
        { restoredLedgerFingerprint: undefined },
        { oldSdkReads: false },
        { thumbnailChecks: false },
        { originalMediaSha256: "e".repeat(64) },
        { stableOutput: undefined },
        { restoredOutput: "c".repeat(64) },
        { migrationsApplied: 1 },
        { repeatMigrationsApplied: 1 },
        { appliedMigration: "unexpected" },
      ]) {
        const changed = structuredClone(report);
        Object.assign(changed.acceptance.stableUpgrades[runtime], changes);
        expect(() => validate(changed)).toThrow(runtime);
      }
    }
    await save("release/alpha.json", {
      ...release,
      version: "1.2.4",
      publishedVersions: [...release.publishedVersions, release.version],
    });
    await rm(join(root, "tests/fixtures"), { recursive: true });
    expect(validate(report)).toBe(report);
    expect(() => validate(wrongMedia)).toThrow("cloudflareLocal");
    await save("release/upgrade-policy.json", {});
    expect(() => validate(report)).toThrow("1.2.3");
  }));
