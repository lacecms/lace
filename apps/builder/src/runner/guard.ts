import { spawn } from "node:child_process";
import type { ExecutionStatus } from "./job.js";

export const executionStatuses = [
  "succeeded",
  "source_invalid",
  "install_failed",
  "build_failed",
] as const;

export async function runGuarded(
  script: string,
  work: string,
  environment: NodeJS.ProcessEnv,
  signal: AbortSignal,
): Promise<ExecutionStatus> {
  if (signal.aborted) return "build_failed";
  const guard = spawn("/opt/lace-builder/job-guard", [process.execPath, script, "job"], {
    cwd: work,
    env: environment,
    stdio: ["ignore", "ignore", "ignore"],
  });
  // Tools are never permitted to write raw data to the container's logs.
  const stop = () => {
    guard.kill("SIGTERM");
    setTimeout(() => {
      if (guard.exitCode === null && guard.signalCode === null) process.exit(1);
    }, 6_000).unref();
  };
  signal.addEventListener("abort", stop, { once: true });
  const result = await new Promise<number | null>((resolve) => {
    guard.once("error", () => resolve(null));
    guard.once("exit", resolve);
  });
  signal.removeEventListener("abort", stop);
  if (result === 4) return "build_failed";
  const status = result === null ? undefined : executionStatuses[result];
  // Without a fence acknowledgement Docker must tear down the PID namespace.
  if (!status) process.exit(1);
  return status;
}
