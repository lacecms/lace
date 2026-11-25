import { CliError, EXIT } from "../shared/core.js";
import { parseFlags } from "../shared/parse-flags.js";

export const backupUsage = {
  create:
    "Usage: lace backup create --target node|cloudflare-remote --output <directory> --quiesced [--operator-env <path>] [--json]",
  restore:
    "Usage: lace backup restore <directory> --target node|cloudflare-remote [--operator-env <path>] [--apply --confirm-target <fingerprint>] [--json]",
};

export interface BackupOptions {
  readonly verb: keyof typeof backupUsage;
  readonly target: "node" | "cloudflare-remote";
  readonly operatorEnv: string | undefined;
  readonly directory: string;
  readonly confirmation: string | undefined;
  readonly json: boolean;
}

export function parseBackupArguments(
  verb: keyof typeof backupUsage,
  argv: readonly string[],
): BackupOptions {
  const invalid = (): never => {
    throw new CliError("USAGE", backupUsage[verb], EXIT.USAGE);
  };
  const { positional, seen, values } = parseFlags(argv, {
    boolean: verb === "create" ? ["--json", "--quiesced"] : ["--json", "--apply"],
    value: ["--target", "--operator-env", verb === "create" ? "--output" : "--confirm-target"],
    positional: verb === "restore",
    invalid,
  });
  const target = values.get("--target");
  if (target !== "node" && target !== "cloudflare-remote") return invalid();
  const operatorEnv = values.get("--operator-env");
  if ((target === "cloudflare-remote") !== (operatorEnv !== undefined)) return invalid();
  const directory = verb === "create" ? values.get("--output") : positional[0];
  if (!directory?.trim() || directory.startsWith("-") || directory.includes("\0")) return invalid();
  const apply = seen.has("--apply");
  const confirmation = values.get("--confirm-target");
  if (
    verb === "create"
      ? !seen.has("--quiesced")
      : positional.length !== 1 ||
        apply !== (confirmation !== undefined) ||
        (confirmation !== undefined && !/^[a-f0-9]{64}$/u.test(confirmation))
  )
    return invalid();
  return { verb, target, operatorEnv, directory, confirmation, json: seen.has("--json") };
}
