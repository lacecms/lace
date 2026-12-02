import type { SourceSelection } from "./source.js";

export type ExecutorRole = "publication" | "preview";

export type BuildJob = SourceSelection & { readonly project: string } & (
    | { readonly role: "publication"; readonly targetVersion: number }
    | { readonly role: "preview"; readonly input: string }
  );

export type ExecutionStatus =
  | "succeeded"
  | "source_invalid"
  | "install_failed"
  | "build_failed"
  | "preview_configuration_unavailable";

export type ExecuteBuild = (
  job: BuildJob,
  destination: string,
  signal: AbortSignal,
) => Promise<ExecutionStatus>;

const jobIdPattern = /^[a-f0-9]{32}(?![\s\S])/u;

export function validJobId(id: string): boolean {
  return jobIdPattern.test(id);
}

export function readExecutionStatus(
  value: unknown,
  role: ExecutorRole,
  id: string,
): ExecutionStatus {
  if (
    typeof value !== "object" ||
    value === null ||
    Object.keys(value).length !== 3 ||
    !("role" in value) ||
    value.role !== role ||
    !("id" in value) ||
    value.id !== id ||
    !("status" in value)
  )
    throw new Error("Invalid executor result.");
  const { status } = value;
  if (
    status !== "succeeded" &&
    status !== "source_invalid" &&
    status !== "install_failed" &&
    status !== "build_failed" &&
    !(role === "preview" && status === "preview_configuration_unavailable")
  )
    throw new Error("Invalid executor status.");
  return status;
}
