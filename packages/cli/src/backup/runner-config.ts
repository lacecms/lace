import { isAbsolute, relative, resolve, sep } from "node:path";
import { realpath } from "node:fs/promises";
import * as v from "valibot";
import { CliError, EXIT } from "../shared/core.js";
import { parseFlags } from "../shared/parse-flags.js";
import { BackupFailure } from "./failure.js";
import { openPrivateFile, privateDirectory } from "./payload.js";

export const runnerUsage =
  "Usage: lace backup runner --config <file> [--recover-run <id> --confirm-stopped]";

export interface RunnerOptions {
  readonly config: string;
  readonly recoverRun: string | undefined;
}

export function parseRunnerArguments(args: readonly string[]): RunnerOptions {
  const invalid = (): never => {
    throw new CliError("USAGE", runnerUsage, EXIT.USAGE);
  };
  const { values, seen } = parseFlags(args, {
    value: ["--config", "--recover-run"],
    boolean: ["--confirm-stopped"],
    invalid,
  });
  const config = values.get("--config");
  const recoverRun = values.get("--recover-run");
  if (
    config === undefined ||
    seen.has("--confirm-stopped") !== (recoverRun !== undefined) ||
    (recoverRun !== undefined && !v.is(v.pipe(v.string(), v.uuid()), recoverRun))
  )
    return invalid();
  return { config, recoverRun };
}

const text = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(4096),
  v.check((value) => [...value].every((character) => character >= " " && character !== "\u007f")),
);
const path = v.pipe(text, v.check(isAbsolute));
const seconds = (fallback: number, maximum: number) =>
  v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maximum)), fallback);
const common = {
  stateDirectory: path,
  archiveDirectory: path,
  preflightSeconds: seconds(30, 300),
  drainSeconds: seconds(120, 3600),
  captureSeconds: seconds(1800, 7200),
};
const httpsOrigin = v.pipe(
  text,
  v.check((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && (value === url.origin || value === url.origin + "/");
    } catch {
      return false;
    }
  }),
);
const runnerConfig = v.variant("target", [
  v.strictObject({
    ...common,
    target: v.literal("node"),
    project: v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_-]{0,62}$/u)),
    composeFile: path,
    overlayFile: path,
    environmentFile: path,
    socketDirectory: path,
  }),
  v.strictObject({
    ...common,
    target: v.literal("cloudflare-remote"),
    worker: v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_-]{0,62}$/u)),
    origin: httpsOrigin,
    operatorEnv: path,
    runnerSecret: v.pipe(v.string(), v.regex(/^[a-zA-Z0-9_-]{43,128}$/u)),
    workerReadToken: v.pipe(text, v.maxLength(512)),
  }),
]);

export type RunnerConfig = v.InferOutput<typeof runnerConfig>;

function nested(parent: string, child: string): boolean {
  const suffix = relative(parent, child);
  return (
    suffix === "" || (!isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(".." + sep))
  );
}

export async function readRunnerConfig(file: string, signal: AbortSignal): Promise<RunnerConfig> {
  try {
    const handle = await openPrivateFile(resolve(file));
    let config: RunnerConfig;
    try {
      const raw = Buffer.alloc(16_385);
      const { bytesRead } = await handle.read(raw, 0, raw.length, 0);
      if (bytesRead === raw.length) throw new Error();
      config = v.parse(runnerConfig, JSON.parse(raw.subarray(0, bytesRead).toString("utf8")));
    } finally {
      await handle.close();
    }
    const directories = [
      config.stateDirectory,
      config.archiveDirectory,
      ...(config.target === "node" ? [config.socketDirectory] : []),
    ];
    for (const [index, directory] of directories.entries()) {
      await privateDirectory(directory);
      if (
        (await realpath(directory)) !== directory ||
        directories.some((other, otherIndex) => otherIndex !== index && nested(directory, other))
      )
        throw new Error();
    }
    signal.throwIfAborted();
    return config;
  } catch {
    throw new BackupFailure(
      "runner-configuration-invalid",
      "Use an owner-only runner config and separate private directories for state, archives and the optional socket.",
      "CONFIG",
    );
  }
}
