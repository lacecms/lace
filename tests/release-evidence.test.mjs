import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { persistAcceptance, validateAcceptance } from "../scripts/release-evidence.mjs";
import { requiredReleaseJourneys } from "../scripts/release-journeys.mjs";
import { lifecycleFixture } from "./release-lifecycle-fixture.mjs";

async function useReceipt(work, options) {
  const fixture = await lifecycleFixture(options);
  try {
    const report = JSON.parse(await readFile(join(fixture.directory, "acceptance.json"), "utf8"));
    report.schemaVersion = 2;
    report.acceptance.journeys = requiredReleaseJourneys(fixture.inventory.release.version);
    const validate = (receipt, inventory = fixture.inventory) =>
      validateAcceptance(receipt, inventory, report.inventorySha256);
    await work({ report, validate, inventory: fixture.inventory });
  } finally {
    await fixture.cleanup();
  }
}

test("version 2 accepts the exact catalog in any order and preserves release-specific coverage", () =>
  useReceipt(
    ({ report, validate }) => {
      expect(report.acceptance.journeys).toHaveLength(32);
      expect(requiredReleaseJourneys("1.1.0")).toHaveLength(34);
      expect(validate(report)).toEqual(report);
      report.acceptance.journeys.reverse();
      expect(validate(report)).toEqual(report);

      for (const changes of [
        { migrationsApplied: 0 },
        { appliedMigration: "0006_entry_reference_purpose" },
        { repeatMigrationsApplied: 1 },
        { sourceRevision: "0".repeat(40) },
        { restoredOutput: "0".repeat(64) },
      ]) {
        const changed = structuredClone(report);
        Object.assign(changed.acceptance.stableUpgrades.cloudflareLocal, changes);
        expect(() => validate(changed)).toThrow("Incomplete 1.1.0 upgrade and restore evidence");
      }
      delete report.acceptance.stableUpgrades.node;
      expect(() => validate(report)).toThrow("Incomplete 1.1.0 upgrade and restore evidence");
    },
    { historicalVersion: "1.2.0" },
  ));

test.each([
  { originVersion: "1.2.0", historicalVersion: "1.2.1" },
  { originVersion: "1.2.1", historicalVersion: undefined },
])(
  "patch receipts require both restores from $originVersion",
  ({ originVersion, historicalVersion }) =>
    useReceipt(
      ({ report, validate }) => {
        expect(validate(report)).toEqual(report);
        const error = `Incomplete ${originVersion} upgrade and restore evidence`;
        for (const changes of [
          { sourceRevision: "0".repeat(40) },
          { migrationsApplied: 1 },
          { appliedMigration: "0007_publication_groups" },
          { repeatMigrationsApplied: 1 },
          { upgradedLedgerFingerprint: "0".repeat(64) },
          { restoredOutput: undefined },
        ]) {
          const changed = structuredClone(report);
          Object.assign(changed.acceptance.stableUpgrades.node, changes);
          expect(() => validate(changed)).toThrow(error);
        }
        delete report.acceptance.stableUpgrades.cloudflareLocal;
        expect(() => validate(report)).toThrow(error);
      },
      { historicalVersion },
    ),
);

test("version 2 diagnoses incomplete, duplicated, unknown and malformed journey IDs", () =>
  useReceipt(({ report, validate }) => {
    const original = report.acceptance.journeys;
    for (const id of ["preview-activation-worker", "compose-build-recovery"]) {
      report.acceptance.journeys = original.filter((journey) => journey !== id);
      expect(() => validate(report)).toThrow(`Missing acceptance journeys: ${id}`);
    }
    report.acceptance.journeys = [...original, original[0]];
    expect(() => validate(report)).toThrow("Duplicate acceptance journey: snapshots");
    report.acceptance.journeys = [...original.slice(1), "unrelated-check"];
    expect(() => validate(report)).toThrow("Unknown acceptance journey: unrelated-check");
    report.acceptance.journeys = [...original, 42];
    expect(() => validate(report)).toThrow("Acceptance journey IDs must be strings");
  }));

test("version 2 binds the receipt to the verified candidate and its actual coverage", () =>
  useReceipt(({ report, validate, inventory }) => {
    const mismatches = [
      [(copy) => (copy.inventorySha256 = "0".repeat(64)), "identity"],
      [(copy) => (copy.acceptance.source.revision = "0".repeat(40)), "identity"],
      [(copy) => copy.acceptance.packages.pop(), "identity"],
      [(copy) => (copy.consumerPlatform = "linux/amd64"), "identity"],
      [
        (copy) => (copy.acceptance.images[0].imageId = "sha256:" + "0".repeat(64)),
        "image identity",
      ],
      [(copy) => copy.imageSmokePlatforms.pop(), "coverage"],
      [(copy) => (copy.realDeploymentVerified = true), "coverage"],
      [(copy) => (copy.schemaVersion = 3), "Unsupported acceptance schema version"],
    ];
    for (const [mutate, diagnostic] of mismatches) {
      const copy = structuredClone(report);
      mutate(copy);
      expect(() => validate(copy)).toThrow(diagnostic);
    }
    expect(() => validate(report, { ...inventory, complete: false })).toThrow("coverage");
  }));

test("persistence revalidates archive bytes and the original inventory digest without overwriting", async () => {
  const fixture = await lifecycleFixture();
  try {
    const { directory, inventory, inventorySha256, harnessRevision, result } = fixture;
    const completed = { inventorySha256, harnessRevision, result };
    const receiptPath = join(directory, "acceptance.json");
    const original = await readFile(receiptPath);
    await expect(persistAcceptance(directory, completed)).rejects.toThrow("EEXIST");
    expect(await readFile(receiptPath)).toEqual(original);
    await rm(receiptPath);
    const inventoryPath = join(directory, "inventory.json");
    const originalInventory = await readFile(inventoryPath);
    await writeFile(inventoryPath, Buffer.concat([originalInventory, Buffer.from(" ")]));
    await expect(persistAcceptance(directory, completed)).rejects.toThrow("Inventory changed");
    await writeFile(inventoryPath, originalInventory);
    await writeFile(join(directory, inventory.packages[0].file), "changed package archive");
    await expect(persistAcceptance(directory, completed)).rejects.toThrow(
      "Artifact checksum mismatch",
    );
    await expect(readFile(receiptPath)).rejects.toThrow("ENOENT");
  } finally {
    await fixture.cleanup();
  }
});
