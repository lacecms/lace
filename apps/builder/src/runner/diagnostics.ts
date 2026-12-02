/** Standalone builder mirror; parity is verified in repository tests. */
/** Closed diagnostic data; never accepts an Error message as a path. */
export const siteBuildFailureReasons = [
  "source_invalid",
  "source_symlink",
  "source_unreadable",
  "source_missing",
  "source_special_file",
  "install_failed",
  "build_failed",
  "version_changed",
  "trigger_unavailable",
  "build_timeout",
  "invalid_build_event",
  "provider_failed",
  // Tracked provider deployment outcomes (Cloudflare Pages).
  "provider_build_failed",
  "provider_deploy_failed",
  "provider_cancelled",
  "provider_skipped",
  "tracking_forbidden",
  "tracking_not_found",
  "tracking_rejected",
  "tracking_timeout",
  "tracking_unconfigured",
] as const;
export type SiteBuildFailureReason = (typeof siteBuildFailureReasons)[number];
export const sourceFailureReasons = siteBuildFailureReasons.slice(0, 5);
export const BUILD_SOURCE_PATH_PATTERN =
  /^(?!.*(?:^|\/)(?:\.{1,2})(?:\/|$))[A-Za-z0-9_.][A-Za-z0-9_. -]*(?:\/[A-Za-z0-9_.][A-Za-z0-9_. -]*)*$/u;
const privateSegments = new Set([
  ".git",
  ".npmrc",
  ".pnpmfile.cjs",
  ".pnpmrc",
  ".netrc",
  ".wrangler",
  ".aws",
  ".ssh",
  ".agents",
  ".codex",
  ".claude",
]);
export function privateBuildSourcePath(location: string): boolean {
  const parts = location.split("/");
  return parts.some(
    (part, index) =>
      privateSegments.has(part) ||
      /^\.env(?:\.|$)/u.test(part) ||
      (part !== ".dev.vars.example" && /^\.dev\.vars(?:\.|$)/u.test(part)) ||
      part.startsWith(".lace-env-") ||
      /^(?:backup|restore)\.env(?:\.|$)/u.test(part) ||
      /\.(?:pem|key|crt|cer|p12|pfx)$/iu.test(part) ||
      (parts[index - 1] === ".lace" && ["data", "tls", "cloudflare-operator.env"].includes(part)),
  );
}

export function safeBuildSourcePath(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 512 ||
    !BUILD_SOURCE_PATH_PATTERN.test(value)
  )
    return undefined;
  if (privateBuildSourcePath(value)) return undefined;
  return value;
}
export function normalizeBuildFailure(
  reason: unknown,
  path?: unknown,
): { reason: SiteBuildFailureReason; path?: string } {
  const known = siteBuildFailureReasons.find((candidate) => candidate === reason);
  const safeReason = known ?? "provider_failed";
  const safePath = sourceFailureReasons.includes(safeReason)
    ? safeBuildSourcePath(path)
    : undefined;
  return { reason: safeReason, ...(safePath === undefined ? {} : { path: safePath }) };
}
