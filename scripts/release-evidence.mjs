import { createHash, randomUUID } from "node:crypto";
import published100 from "../release/published-1.0.0.json" with { type: "json" };
import published110 from "../release/published-1.1.0.json" with { type: "json" };
import published120 from "../release/published-1.2.0.json" with { type: "json" };
import published121 from "../release/published-1.2.1.json" with { type: "json" };
import { link, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { checksum, verifyInventory, verifyInventoryWithDigest } from "./release-artifacts.mjs";
import { releaseAcceptanceSchemaVersion, validateReleaseJourneys } from "./release-journeys.mjs";
import { withArtifactLock } from "./release-lock.mjs";

export const hashBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fields = new Set(
  `schemaVersion recordedAt recordedDateEuropeRome artifactDirectory inventorySha256 harnessRevision harnessChangesAfterPackaging shippingArtifactsChangedAfterPackaging imageSmokePlatforms consumerPlatform remotePublicationPerformed realDeploymentVerified audit ownerPrerequisites acceptance preparedImages allPreparedImages sourceChecks registryChecks releaseSpecificAcceptance result version templateVersion platform source builds journeys packages images revision preview fingerprint first failed retried firstVersion recoveredVersion name file sha256 kind coordinate manifestCoordinate localTag imageId smokePassed licenseRecords vulnerabilities high moderate critical policy releaseTests generatorTests focusedCliTests focusedWorkspaceTasks fullWorkspaceTasks rootFiles rootTests openSpecItems typecheck lint format openapi frozenInstall thirdPartyDependenciesChanged sourceRevision alphaFivePublicPackages alphaFivePublicImageManifests alphaSixPackageVersionStatuses alphaSixImageManifestStatuses npmRights ghcrWriteRights node cloudflareLocal checks rc5Cutovers stableUpgrades generatorSha256 beforeFingerprint upgradedFingerprint restoredFingerprint originalOutput stableOutput restoredOutput newMediaSha256 originalMediaSha256 migrationsApplied ledgerFingerprint upgradedLedgerFingerprint restoredLedgerFingerprint schemaFingerprint upgradedSchemaFingerprint restoredSchemaFingerprint originImages oldSdkReads thumbnailChecks api builder index platforms amd64 arm64`.split(
    /\s+/u,
  ),
);

const migrationFields = new Set([...fields, "appliedMigration", "repeatMigrationsApplied"]);

function publicFields(value, allowed) {
  if (Array.isArray(value)) {
    for (const item of value) publicFields(item, allowed);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (!allowed.has(key)) throw new Error(`Non-public acceptance field: ${key}`);
      publicFields(item, allowed);
    }
  }
  if (typeof value === "string" && /\/(?:Users|home|private|var)\//u.test(value))
    throw new Error("Private absolute path in acceptance evidence");
}

function validateStableUpgrades(accepted, inventory) {
  if (!inventory.complete || !inventory.publicationEligible || accepted.source.preview)
    throw new Error("Stable upgrade evidence requires a complete clean-source inventory");
  const addsGroups = inventory.release.version === "1.2.0";
  const [originVersion, stableOrigin] = {
    "1.1.0": ["1.0.0", published100],
    "1.2.0": ["1.1.0", published110],
    "1.2.1": ["1.2.0", published120],
    "1.2.2": ["1.2.1", published121],
  }[inventory.release.version];
  for (const kind of ["node", "cloudflareLocal"]) {
    const proof = accepted.stableUpgrades?.[kind];
    if (
      !proof ||
      (inventory.release.version === "1.1.0" &&
        !accepted.journeys.includes("stable-upgrade-and-restore-" + kind)) ||
      proof.sourceRevision !== stableOrigin.sourceRevision ||
      proof.generatorSha256 !== stableOrigin.generatorSha256 ||
      !isDeepStrictEqual(proof.originImages, stableOrigin.images) ||
      proof.migrationsApplied !== (addsGroups ? 1 : 0) ||
      (addsGroups &&
        (proof.appliedMigration !== "0007_publication_groups" ||
          proof.repeatMigrationsApplied !== 0)) ||
      (["1.2.1", "1.2.2"].includes(inventory.release.version) &&
        (proof.appliedMigration !== null || proof.repeatMigrationsApplied !== 0)) ||
      proof.oldSdkReads !== true ||
      proof.thumbnailChecks !== true ||
      proof.beforeFingerprint !== proof.upgradedFingerprint ||
      proof.beforeFingerprint !== proof.restoredFingerprint ||
      (proof.ledgerFingerprint !== proof.upgradedLedgerFingerprint) !== addsGroups ||
      proof.ledgerFingerprint !== proof.restoredLedgerFingerprint ||
      (proof.schemaFingerprint !== proof.upgradedSchemaFingerprint) !== addsGroups ||
      proof.schemaFingerprint !== proof.restoredSchemaFingerprint ||
      proof.originalOutput !== proof.restoredOutput ||
      proof.originalMediaSha256 === proof.newMediaSha256 ||
      ![
        proof.beforeFingerprint,
        proof.ledgerFingerprint,
        proof.schemaFingerprint,
        proof.upgradedLedgerFingerprint,
        proof.upgradedSchemaFingerprint,
        proof.originalOutput,
        proof.stableOutput,
        proof.originalMediaSha256,
        proof.newMediaSha256,
      ].every((value) => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value))
    )
      throw new Error(`Incomplete ${originVersion} upgrade and restore evidence for ${kind}`);
  }
}

export function validateAcceptance(report, inventory, inventorySha256) {
  const historical = report?.schemaVersion === 1;
  if (!historical && report?.schemaVersion !== releaseAcceptanceSchemaVersion)
    throw new Error("Unsupported acceptance schema version");
  const currentUpgrade = ["1.2.0", "1.2.1", "1.2.2"].includes(inventory.release.version);
  if (currentUpgrade && historical)
    throw new Error(`${inventory.release.version} requires version 2 evidence`);
  publicFields(report, currentUpgrade ? migrationFields : fields);
  const accepted = report.acceptance;
  const sameRecords = historical
    ? (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected)
    : isDeepStrictEqual;
  if (
    report.inventorySha256 !== inventorySha256 ||
    !/^[a-f0-9]{40}$/u.test(report.harnessRevision) ||
    accepted?.result !== "passed" ||
    accepted.version !== inventory.release.version ||
    accepted.templateVersion !== inventory.release.templateVersion ||
    !inventory.release.platforms.includes(accepted.platform) ||
    report.consumerPlatform !== accepted.platform ||
    !sameRecords(accepted.source, inventory.source) ||
    !sameRecords(accepted.packages, inventory.packages) ||
    (historical && (!Array.isArray(accepted.journeys) || !accepted.journeys.length))
  )
    throw new Error("Acceptance identity/results differ from inventory");
  if (!historical) {
    if (
      inventory.complete !== true ||
      inventory.publicationEligible !== true ||
      inventory.source.preview !== false ||
      typeof report.harnessRevision !== "string" ||
      report.remotePublicationPerformed !== false ||
      report.realDeploymentVerified !== false ||
      !Array.isArray(report.imageSmokePlatforms) ||
      !isDeepStrictEqual(
        [...report.imageSmokePlatforms].sort(),
        [...inventory.release.platforms].sort(),
      )
    )
      throw new Error("Acceptance coverage metadata differs from the verified local inventory");
    validateReleaseJourneys(accepted.journeys, inventory.release.version);
  }
  if (inventory.release.version === "1.0.0") {
    for (const kind of ["node", "cloudflareLocal"]) {
      const proof = accepted.rc5Cutovers?.[kind];
      if (
        !proof ||
        proof.sourceRevision !== "bb3d17e813f504c2133a7664af0174c5e0a60cf0" ||
        proof.generatorSha256 !==
          "a436e4b08913ad512a35b734c50c04a772cd3b92e841960746da5e303be22260" ||
        proof.migrationsApplied !== 5 ||
        proof.beforeFingerprint !== proof.upgradedFingerprint ||
        proof.beforeFingerprint !== proof.restoredFingerprint ||
        proof.originalOutput !== proof.restoredOutput ||
        ![
          proof.beforeFingerprint,
          proof.originalOutput,
          proof.stableOutput,
          proof.originalMediaSha256,
          proof.newMediaSha256,
        ].every((value) => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value)) ||
        proof.originalMediaSha256 === proof.newMediaSha256
      )
        throw new Error("Incomplete RC5 cutover and restore evidence for " + kind);
    }
  }
  if (currentUpgrade || inventory.release.version === "1.1.0")
    validateStableUpgrades(accepted, inventory);
  const expected = inventory.images.filter((image) => image.platform === accepted.platform);
  if (!sameRecords(accepted.images, expected)) throw new Error("Acceptance image identity differs");
  return report;
}

export async function writeExclusive(path, bytes) {
  const temporary = `${path}.${randomUUID()}.pending`;
  await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
  try {
    await link(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function acceptanceBytes(directory, inventory, { requireCurrent = false } = {}) {
  const bytes = await readFile(join(directory, "acceptance.json"));
  const report = validateAcceptance(
    JSON.parse(bytes),
    inventory,
    await checksum(join(directory, "inventory.json")),
  );
  if (requireCurrent && report.schemaVersion !== releaseAcceptanceSchemaVersion)
    throw new Error(
      `New releases require acceptance receipt version ${releaseAcceptanceSchemaVersion}`,
    );
  return bytes;
}

export async function persistAcceptance(directory, { result, harnessRevision, inventorySha256 }) {
  if (result?.result !== "passed" || !/^[a-f0-9]{64}$/u.test(inventorySha256))
    throw new Error("Acceptance did not complete against a verified inventory");
  const { inventory } = await verifyInventoryWithDigest(directory, inventorySha256);
  const report = {
    schemaVersion: releaseAcceptanceSchemaVersion,
    recordedAt: new Date().toISOString(),
    inventorySha256,
    harnessRevision,
    imageSmokePlatforms: inventory.release.platforms,
    consumerPlatform: result.platform,
    remotePublicationPerformed: false,
    realDeploymentVerified: false,
    acceptance: result,
  };
  validateAcceptance(report, inventory, report.inventorySha256);
  await writeExclusive(join(directory, "acceptance.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

export async function importAcceptance({ directory, receipt, apply = false }) {
  const work = async () => {
    const inventory = await verifyInventory(directory);
    const bytes = await readFile(receipt);
    validateAcceptance(
      JSON.parse(bytes),
      inventory,
      await checksum(join(directory, "inventory.json")),
    );
    try {
      const existing = await readFile(join(directory, "acceptance.json"));
      if (!existing.equals(bytes))
        throw new Error("Existing acceptance differs; refusing overwrite");
      return { action: "already-imported", sha256: hashBytes(bytes) };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (apply) await writeExclusive(join(directory, "acceptance.json"), bytes);
    return { action: apply ? "imported" : "would-import", sha256: hashBytes(bytes) };
  };
  return apply ? withArtifactLock(directory, "import-acceptance", work) : work();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const options = {};
  const seen = new Set();
  try {
    for (let i = 0; i < args.length; i++) {
      const key = args[i];
      if (seen.has(key)) throw new Error("Duplicate option");
      seen.add(key);
      if (key === "--apply") options.apply = true;
      else if (
        ["--artifacts", "--receipt"].includes(key) &&
        args[i + 1] &&
        !args[i + 1].startsWith("--")
      )
        options[key === "--artifacts" ? "directory" : "receipt"] = resolve(args[++i]);
      else throw new Error("Use --artifacts <directory> --receipt <json> [--apply]");
    }
    if (!options.directory || !options.receipt) throw new Error("Artifacts and receipt required");
    console.info(JSON.stringify(await importAcceptance(options), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
