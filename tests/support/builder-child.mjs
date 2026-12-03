import { FixedCommandBuilder } from "../../apps/builder/dist/index.js";
const { settings, version } = JSON.parse(process.argv[2]);
const { executePublication } =
  await import("../../apps/builder/dist/runner/publication-executor.js");
const { copyBuildTree } = await import("../../apps/builder/dist/runner/result-tree.js");
const builder = new FixedCommandBuilder({
  ...settings,
  versionReader: async () => version,
  execute: async (job, destination, signal) => {
    const { status, output } = await executePublication(job, settings, signal);
    if (output) await copyBuildTree(output, destination, signal, { result: true });
    return status;
  },
});
const result = await builder.build({ buildId: `interruption-${version}`, targetVersion: version });
process.send(result);
process.disconnect();
