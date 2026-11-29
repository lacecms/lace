import { readFile } from "node:fs/promises";

export const packedOperationsCases = [
  "Operations rotated builder, hook and Pages credentials reject old values and recover",
  ...["node", "worker"].flatMap((kind) => [
    `Operations ${kind}: health, migration failure, release identity and safe structured logs`,
    `Operations ${kind}: coordinated restore, missing/corrupt media and credential rotation`,
  ]),
];

export async function runAcceptanceVerification(
  { stage, projects, expectedCases, reportPath, env, timeoutMs },
  run,
) {
  const output = await run(
    stage,
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      "--config",
      "vitest.verification.config.mjs",
      ...projects.flatMap((project) => ["--project", project]),
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${reportPath}`,
    ],
    { env, timeoutMs },
  );
  const report = JSON.parse(await readFile(reportPath, "utf8"));
  if (report.success !== true) throw new Error(`${stage}: verification did not pass`);
  const cases = report.testResults.flatMap((file) => file.assertionResults);
  for (const title of expectedCases) {
    const results = cases.filter((result) => result.fullName === title);
    if (results.length !== 1 || results[0].status !== "passed")
      throw new Error(`${stage}: required case did not pass exactly once: ${title}`);
  }
  return output;
}
