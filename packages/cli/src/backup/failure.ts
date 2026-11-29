import { CliError, EXIT } from "../shared/core.js";

export class BackupFailure extends CliError {
  public constructor(
    readonly reason: string,
    readonly nextAction: string,
    code: "CONFIG" | "SCHEMA_UNSUPPORTED" | "OPERATION_FAILED" = "OPERATION_FAILED",
  ) {
    super(
      code,
      "Backup operation could not complete.",
      code === "CONFIG"
        ? EXIT.CONFIG
        : code === "SCHEMA_UNSUPPORTED"
          ? EXIT.SCHEMA
          : EXIT.OPERATION,
    );
  }
}
