import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { packedPreviewJourney } from "../scripts/journeys/packed-preview.mjs";

const fixtureTitles = [
  "packed node consumer exercises protected preview end to end",
  "packed worker consumer exercises protected preview end to end",
  "generated node entry point activates and withdraws preview",
  "generated vps entry point activates and withdraws preview",
  "generated worker entry point activates and withdraws preview",
];

test.each(["passed", "skipped", "failed"])(
  "saved-artifact preview uses only the inventory inputs and records passing cases (%s)",
  async (status) => {
    const parent = await mkdtemp(join(tmpdir(), "lace-preview-journey-test-"));
    vi.stubEnv("LACE_ACCEPTANCE_API_IMAGE", "other-api:local");
    vi.stubEnv("LACE_ACCEPTANCE_BUILDER_IMAGE", "other-builder:local");
    try {
      const generator = "/candidate/extracted/create-lace/dist/bin.js";
      const tarballs = new Map([["@lacecms/astro", "/candidate/astro.tgz"]]);
      const images = { api: "sha256:" + "a".repeat(64), builder: "sha256:" + "b".repeat(64) };
      const installPackedConsumer = vi.fn();
      const run = vi.fn(async (stage, command, args, options) => {
        if (stage !== "packed-draft-preview") {
          expect(command).toBe(process.execPath);
          expect(args).toEqual([generator, "create", args[2], "--cloudflare"]);
          return "";
        }
        expect(args).not.toContain("preview-node-development");
        expect(options.env).toMatchObject({
          LACE_TEST_PREVIEW_API_IMAGE: images.api,
          LACE_TEST_PREVIEW_BUILDER_IMAGE: images.builder,
          LACE_TEST_PREVIEW_REQUIRE_IMAGE_IDS: "1",
        });
        if (status === "failed") throw new Error("packed-draft-preview: failed");
        const assertions = fixtureTitles.map((fullName, index) => ({
          fullName,
          status: index === 4 ? status : "passed",
        }));
        const reportPath = args.at(-1).split("=")[1];
        await writeFile(
          reportPath,
          JSON.stringify({ success: true, testResults: [{ assertionResults: assertions }] }),
        );
        for (const kind of ["node", "worker"])
          await writeFile(join(options.env.LACE_TEST_PREVIEW_MEASUREMENTS, `${kind}.json`), "{}");
        return "";
      });
      const result = packedPreviewJourney({
        parent,
        generator,
        tarballs,
        images,
        installPackedConsumer,
        run,
        sanitize: (value) => value,
      });
      if (status === "passed") {
        await expect(result).resolves.toEqual([
          "packed-preview-node",
          "packed-preview-worker",
          "preview-activation-node-development",
          "preview-activation-vps",
          "preview-activation-worker",
        ]);
      } else {
        await expect(result).rejects.toThrow("packed-draft-preview:");
      }
      expect(installPackedConsumer.mock.calls).toEqual([
        [join(parent, "preview-consumer"), tarballs, "vendor"],
        [join(parent, "preview-deployments"), tarballs, "vendor"],
      ]);
      expect(run.mock.calls.map(([stage]) => stage)).toEqual([
        "generate-preview",
        "generate-preview-deployments",
        "packed-draft-preview",
      ]);
    } finally {
      vi.unstubAllEnvs();
      await rm(parent, { recursive: true, force: true });
    }
  },
);
