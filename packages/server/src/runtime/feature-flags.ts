import { parseMcpEnabled } from "./mcp-settings.js";

/** Optional runtime surfaces switched by environment variables. */
export interface RuntimeFeatureFlags {
  /** Browser API reference; machine-readable OpenAPI is always served. */
  readonly apiDocsEnabled: boolean;
  readonly mcpEnabled: boolean;
}

export interface RuntimeFeatureFlagIssue {
  readonly reason: "invalid";
  readonly variable: keyof RuntimeFeatureFlagEnvironment;
}

export interface RuntimeFeatureFlagEnvironment {
  readonly LACE_API_DOCS_ENABLED?: unknown;
  readonly LACE_SCHEDULE_PROCESSING_ENABLED?: unknown;
  readonly LACE_SCHEDULE_INTAKE_ENABLED?: unknown;
  readonly LACE_MCP_ENABLED?: unknown;
}

/**
 * The one rule both runtime settings parsers use: absent or `false` disables a
 * flag, `true` enables it, anything else is an issue naming the variable only.
 * A flag with an issue reads as disabled.
 */
export function parseRuntimeFeatureFlags(
  environment: RuntimeFeatureFlagEnvironment,
  executorConfigured = true,
): {
  readonly flags: RuntimeFeatureFlags & {
    readonly scheduleProcessingEnabled: boolean;
    readonly scheduleIntakeEnabled: boolean;
  };
  readonly issues: readonly RuntimeFeatureFlagIssue[];
} {
  const issues: RuntimeFeatureFlagIssue[] = [];
  let mcpEnabled = false;
  try {
    mcpEnabled = parseMcpEnabled(environment.LACE_MCP_ENABLED);
  } catch {
    issues.push({ reason: "invalid", variable: "LACE_MCP_ENABLED" });
  }
  function enabled(variable: keyof RuntimeFeatureFlagEnvironment) {
    const value = environment[variable];
    if (value !== undefined && value !== "true" && value !== "false")
      issues.push({ reason: "invalid", variable });
    return value === "true";
  }
  const apiDocsEnabled = enabled("LACE_API_DOCS_ENABLED");
  const scheduleProcessingEnabled =
    enabled("LACE_SCHEDULE_PROCESSING_ENABLED") && executorConfigured;
  const scheduleIntakeEnabled =
    enabled("LACE_SCHEDULE_INTAKE_ENABLED") && scheduleProcessingEnabled;
  return Object.freeze({
    flags: Object.freeze({
      apiDocsEnabled,
      mcpEnabled,
      scheduleProcessingEnabled,
      scheduleIntakeEnabled,
    }),
    issues: Object.freeze(issues),
  });
}
