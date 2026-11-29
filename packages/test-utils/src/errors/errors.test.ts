import { expect, test } from "vitest";
import { InvariantError, LaceError } from "@lacecms/content";
import { errorMatrixCases } from "./error-matrix.js";

const codes: Readonly<Record<string, string>> = {
  AuthenticationRequiredError: "AUTHENTICATION_REQUIRED",
  FieldConfigurationError: "FIELD_CONFIGURATION_INVALID",
  ContractValidationError: "VALIDATION_FAILED",
  ContentValidationError: "VALIDATION_FAILED",
  PublicationPrerequisiteError: "VALIDATION_FAILED",
  BlockConfigurationError: "BLOCK_CONFIGURATION_INVALID",
  BlockMigrationError: "missing_step",
  ConfigurationError: "CONFIGURATION_INVALID",
  ReferenceGraphChangedError: "CONFLICT",
  BuildExportVersionChangedError: "BUILD_EXPORT_VERSION_CHANGED",
  BuildExportCursorError: "CONTENT_INVALID_STATE",
  BlockOrderError: "CONTENT_INVALID_STATE",
  CollectionQueryValidationError: "CONTENT_INVALID_STATE",
  RateLimitExceededError: "RATE_LIMITED",
  StaleSynchronizationError: "CONFIGURATION_SYNC_STALE",
  ObjectStorageError: "STORAGE_UNAVAILABLE",
  MediaThumbnailUnavailableError: "MEDIA_THUMBNAIL_UNAVAILABLE",
  RuntimeConfigurationError: "RUNTIME_CONFIGURATION_INVALID",
  InvariantError: "INTERNAL_INVARIANT",
  LaceError: "INTERNAL_PRIVATE",
};

const inheritedNames: Readonly<Record<string, string>> = {
  CollectionQueryValidationError: "DomainError",
  PublicationPrerequisiteError: "ContentValidationError",
};

test.each(
  errorMatrixCases.filter(
    ({ errorClass }) => errorClass === LaceError || errorClass.prototype instanceof LaceError,
  ),
)("LaceError keeps its code and name: $name", ({ create, name }) => {
  const error = create();
  expect(error).toBeInstanceOf(LaceError);
  expect((error as LaceError).code).toBe(codes[name] ?? name.split(":")[1]);
  expect(error.name).toBe(inheritedNames[name] ?? name.split(":")[0]);
});

test("invariant errors retain the cause without changing their message", () => {
  const cause = new Error("private cause");
  const error = new InvariantError("Required capability unavailable.", { cause });
  expect(error.cause).toBe(cause);
  expect(error.message).toBe("Required capability unavailable.");
});
