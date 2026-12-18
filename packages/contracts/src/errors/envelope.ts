import { previewFailureReasons } from "@lacecms/domain";
import { ContentValidationError } from "@lacecms/content";
import * as v from "valibot";
import { jsonObjectSchema } from "../shared/json.js";
import {
  contractValidationIssueSchema,
  ContractValidationError,
  referenceCycleDetailsSchema,
} from "../shared/validation-error.js";
import type { ContractValidationIssue } from "../shared/validation-error.js";

export { contractValidationIssueSchema, ContractValidationError };
export type { ContractValidationIssue };

export const errorCodeSchema = v.picklist([
  "AUTHENTICATION_REQUIRED",
  "AUTHORIZATION_DENIED",
  "BACKUP_BUSY",
  "BACKUP_IDEMPOTENCY_CONFLICT",
  "BACKUP_STATE_CHANGED",
  "BACKUP_UNAVAILABLE",
  "PUBLICATION_GROUP_UNAVAILABLE",
  "PUBLICATION_SCHEDULE_UNAVAILABLE",
  "BUILD_EXPORT_VERSION_CHANGED",
  "CONFLICT",
  "CONTENT_INVALID_STATE",
  "CONTENT_LINKS_IN_USE",
  "CONTENT_LINK_IMPACT_CHANGED",
  "CONTENT_REFERENCE_IMPACT_CHANGED",
  "CONTENT_REFERENCES_IN_USE",
  "CONTENT_REFERENCE_REVIEW_REQUIRED",
  "CONTENT_MODEL_CARDINALITY_CONFLICT",
  "CONTENT_NOT_PUBLISHED",
  "CONTENT_PAGE_SINGLETON",
  "CONTENT_PUBLISHED_IMMUTABLE",
  "CONTENT_REVISION_CONFLICT",
  "CONTENT_ROUTE_CONFLICT",
  "LAST_ADMIN_PROTECTED",
  "MEDIA_IN_USE",
  "MEDIA_THUMBNAIL_UNAVAILABLE",
  "MEDIA_UPDATE_CONFLICT",
  "INTERNAL_ERROR",
  "INVALID_CREDENTIALS",
  "INVITATION_INVALID",
  "NOT_FOUND",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "RESET_INVALID",
  "TRASH_REVIEW_EXPIRED",
  "TRASH_REVIEW_CHANGED",
  "TRASH_REQUEST_KEY_CONFLICT",
  "VALIDATION_FAILED",
  ...previewFailureReasons,
]);

export const errorEnvelopeSchema = v.strictObject({
  error: v.strictObject({
    code: errorCodeSchema,
    details: v.optional(jsonObjectSchema),
    message: v.string(),
  }),
});

export type ErrorEnvelope = v.InferOutput<typeof errorEnvelopeSchema>;
export type LaceErrorCode = v.InferOutput<typeof errorCodeSchema>;
/** An error code as consumers read it: a known code, or one a newer API introduced. */
export type ReportedLaceErrorCode = LaceErrorCode | (string & {});
/** An error envelope as consumers read it; its code may be unknown to this release. */
export interface TolerantErrorEnvelope {
  readonly error: Omit<ErrorEnvelope["error"], "code"> & { readonly code: ReportedLaceErrorCode };
}

/** JSON Pointer paths for Valibot and portable content validation issues. */
export function contractIssuePointer(path: readonly unknown[] | undefined): string {
  if (!path?.length) return "";
  return path
    .map((part) => (typeof part === "object" && part !== null && "key" in part ? part.key : part))
    .map((part) => `/${String(part).replaceAll("~", "~0").replaceAll("/", "~1")}`)
    .join("");
}
export function toContractValidationIssues(
  issues: readonly { readonly path?: readonly unknown[] | undefined; readonly type?: string }[],
  preserveType = false,
): ContractValidationIssue[] {
  return issues.map((issue) => ({
    code: preserveType && issue.type ? issue.type : "invalid_value",
    message: "The submitted value is invalid.",
    path: contractIssuePointer(issue.path),
  }));
}
export const validationErrorDetailsSchema = v.strictObject({
  issues: v.array(contractValidationIssueSchema),
});

export function toContentValidationIssues(
  error: ContentValidationError,
  includeReferenceDetails = false,
): ContractValidationIssue[] {
  return error.issues.map((issue) => {
    const base = {
      code: issue.code,
      message: issue.message,
      path: contractIssuePointer(issue.path),
    };
    if (!includeReferenceDetails || issue.code !== "reference_cycle") return base;
    const details = v.safeParse(referenceCycleDetailsSchema, issue.details);
    return details.success ? { ...base, code: "reference_cycle", details: details.output } : base;
  });
}

export interface ClassifiedError {
  readonly body: ErrorEnvelope;
  readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 422 | 429 | 500 | 503;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Creates a safe validation envelope from already-normalized contract issues. */
export function validationError(
  issues: readonly ContractValidationIssue[],
): ClassifiedError & { readonly status: 422 } {
  return {
    body: {
      error: {
        code: "VALIDATION_FAILED",
        details: { issues: [...issues] },
        message: "The request did not satisfy the API contract.",
      },
    },
    status: 422,
  };
}
