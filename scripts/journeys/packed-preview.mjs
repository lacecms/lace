import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { runAcceptanceVerification } from "../acceptance-verification.mjs";

const cases = {
  "packed-preview-node": "packed node consumer exercises protected preview end to end",
  "packed-preview-worker": "packed worker consumer exercises protected preview end to end",
  "preview-activation-node-development":
    "generated node entry point activates and withdraws preview",
  "preview-activation-vps": "generated vps entry point activates and withdraws preview",
  "preview-activation-worker": "generated worker entry point activates and withdraws preview",
};

export async function packedPreviewJourney({
  parent,
  generator,
  tarballs,
  installPackedConsumer,
  images,
  run,
  sanitize,
}) {
  const project = join(parent, "preview-consumer");
  const deployments = join(parent, "preview-deployments");
  const measurements = join(parent, "preview-measurements");
  await mkdir(measurements);
  for (const [stage, target] of [
    ["generate-preview", project],
    ["generate-preview-deployments", deployments],
  ]) {
    await run(stage, process.execPath, [generator, "create", target, "--cloudflare"]);
    // Preview snapshots exclude .lace, so commit the fixture tarballs under vendor.
    await installPackedConsumer(target, tarballs, "vendor");
  }

  const ownedImages = [];
  try {
    const imageRefs = images ?? {};
    if (!images) {
      for (const kind of ["api", "builder"]) {
        const override = process.env[`LACE_ACCEPTANCE_${kind.toUpperCase()}_IMAGE`];
        imageRefs[kind] = override ?? `lace-preview-${kind}-${randomUUID()}:local`;
        if (override) continue;
        await run(
          `image-${kind}`,
          "docker",
          ["build", "-f", `apps/${kind}/Dockerfile`, "-t", imageRefs[kind], "."],
          { timeoutMs: 20 * 60_000 },
        );
        ownedImages.push(imageRefs[kind]);
      }
    }
    const projects = ["packed-draft-preview", "preview-deployments"];
    const expectedCases = Object.values(cases);
    if (!images) {
      projects.push("preview-node-development");
      expectedCases.push(
        "repository Node preview pins committed reference source and keeps HTTPS frontend reload",
      );
    }
    const output = await runAcceptanceVerification(
      {
        stage: "packed-draft-preview",
        projects,
        expectedCases,
        reportPath: join(parent, "preview-results.json"),
        env: {
          LACE_VERIFY_PACKED_ROOT: project,
          LACE_VERIFY_PREVIEW_DEPLOYMENTS_ROOT: deployments,
          LACE_TEST_PREVIEW_API_IMAGE: imageRefs.api,
          LACE_TEST_PREVIEW_BUILDER_IMAGE: imageRefs.builder,
          LACE_TEST_PREVIEW_REQUIRE_IMAGE_IDS: images ? "1" : "0",
          LACE_TEST_PREVIEW_MEASUREMENTS: measurements,
        },
        timeoutMs: 20 * 60_000,
      },
      run,
    );
    console.info(sanitize(output));
    for (const kind of ["node", "worker"]) {
      const result = await readFile(join(measurements, `${kind}.json`), "utf8");
      console.info(`Packed preview measurement ${sanitize(result)}`);
    }
    return Object.keys(cases);
  } finally {
    if (ownedImages.length)
      await run("remove-preview-images", "docker", ["image", "rm", ...ownedImages]);
  }
}
