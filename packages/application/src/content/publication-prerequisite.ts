import { ContentValidationError, type ContentValidationIssue } from "@lacecms/content";

/** Carries the first issue's prerequisite to background processing without exposing draft values. */
export class PublicationPrerequisiteError extends ContentValidationError {
  public constructor(
    issues: readonly ContentValidationIssue[],
    public readonly blocker: string,
  ) {
    super(issues);
  }
}
