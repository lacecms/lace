import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  packedOperationsCases,
  runAcceptanceVerification,
} from "../scripts/acceptance-verification.mjs";
import { createReleaseJourneyRecorder } from "../scripts/release-journeys.mjs";

test.each(["passed", "skipped", "missing", "injected failure"])(
  "a required operations case supplies evidence only when it passed (%s)",
  async (status) => {
    const scratch = await mkdtemp(join(tmpdir(), "lace-verification-test-"));
    try {
      const reportPath = join(scratch, "operations.json");
      const evidence = createReleaseJourneyRecorder("1.1.0");
      const run = async () => {
        if (status === "injected failure") throw new Error("operations: injected failure");
        const results = packedOperationsCases.map((fullName) => ({ fullName, status: "passed" }));
        if (status === "missing") results.pop();
        if (status === "skipped") results.at(-1).status = "skipped";
        await writeFile(
          reportPath,
          JSON.stringify({ success: true, testResults: [{ assertionResults: results }] }),
        );
      };
      const record = async () => {
        await runAcceptanceVerification(
          {
            stage: "operations",
            projects: ["operations"],
            expectedCases: packedOperationsCases,
            reportPath,
          },
          run,
        );
        evidence.record("packed-platform-restore-rotation");
      };
      if (status === "passed") {
        await record();
        expect(evidence.list()).toEqual(["packed-platform-restore-rotation"]);
      } else {
        await expect(record()).rejects.toThrow(/operations: (required case|injected failure)/u);
        expect(evidence.list()).toEqual([]);
        expect(evidence.assertComplete).toThrow("packed-platform-restore-rotation");
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  },
);
