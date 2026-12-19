// Directory dependencies: shared ← ports ← content, media, accounts, backup, builds, outbox, configuration; content, ports, shared ← preview.
export const packageName = "@lacecms/application";

/** Build-export page failures the HTTP boundary maps to stable responses. */
export { BuildExportCursorError, BuildExportVersionChangedError } from "@lacecms/domain";
/** Portable helpers that import clients apply exactly as the server does. */
export { isMediaFocalCoordinate, normalizeMediaTags, normalizeMediaText } from "@lacecms/domain";
export { canonicalizeJson, encodeEntryLink } from "@lacecms/content";
export { isContentModelKind, resolveModelKind } from "@lacecms/domain";
export type { ContentModelKind } from "@lacecms/domain";

// Shared
export * from "./shared/brands.js";
export * from "./shared/pagination.js";
export * from "./shared/limits.js";
export * from "./shared/actors.js";
export * from "./shared/text.js";
export { contentModelRoute } from "./shared/model-route.js";
export { MEDIA_THUMBNAIL_PREFIX, mediaThumbnailKey } from "./shared/media-thumbnail-key.js";
export {
  actorPermissions,
  effectiveActorPermissions,
  requireContentReader,
  requireSettingsManager,
  requireUsersManager,
} from "./shared/permissions.js";

// Ports
export * from "./ports/infrastructure.js";
export * from "./ports/outbox.js";
export * from "./ports/links.js";
export * from "./ports/references.js";
export * from "./content/reference-reads.js";
export * from "./ports/content.js";
export * from "./ports/publication-schedules.js";
export type * from "./ports/schedule-commands.js";
export type * from "./ports/schedule-reads.js";
export { PublicationScheduleReads } from "./content/schedule-reads.js";
export type * from "./ports/entry-trash.js";
export type * from "./ports/entry-trash-reviews.js";
export type * from "./ports/entry-trash-groups.js";
export type { ContentMutation, ContentMutationObserver } from "./content/mutation-observer.js";
export * from "./ports/media.js";
export * from "./ports/media-thumbnails.js";
export * from "./ports/builds.js";
export * from "./ports/backup.js";
export * from "./ports/security.js";
export * from "./ports/preview.js";
export * from "./ports/preview-access.js";
export * from "./ports/preview-storage.js";

// Content
export * from "./content/authority.js";
export * from "./content/collection-queries.js";
export { EntryTrashUseCases, type MoveToTrashInput } from "./content/entry-trash.js";
export * from "./content/entry-trash-group-access.js";
export { finalizeTrashGroup } from "./content/entry-trash-group-closure.js";
export {
  processSelectedTrashMember,
  type TrashMemberProgress,
} from "./content/entry-trash-member.js";
export * from "./content/trash-retention.js";
export { TrashMaintenance } from "./content/trash-maintenance.js";
export {
  ContentLinkUseCases,
  assertLinkImpactAcknowledgment,
  assertLinkPageLimit,
  decodeLinkImpactReceipt,
  decodeReferenceImpactReceipt,
  encodeLinkImpactReceipt,
  encodeReferenceImpactReceipt,
  internalLinkIssuePath,
  referenceImpactChanged,
} from "./content/internal-links.js";
export { routeLessModelKeys } from "./content/route-less-links.js";
export * from "./content/published-projection.js";
export { snapshotEntryReferences } from "./content/publication-projection.js";
export * from "./content/use-case-inputs.js";
export {
  duplicateTitle,
  normalizeDraftCandidate,
  seoEnabled,
  type NormalizeDraftCandidateInput,
  type NormalizedDraftCandidate,
} from "./content/draft-normalization.js";
export * from "./content/use-cases.js";

// Media
export * from "./media/use-cases.js";
export * from "./media/types.js";
export * from "./media/limits.js";
export * from "./media/thumbnails.js";
export { reconcileMediaThumbnails } from "./media/thumbnail-reconciliation.js";
export { detectMediaMimeType, sanitizeMediaFilename, collectMediaBytes } from "./media/upload.js";
export { normalizeMediaMetadataPatch } from "./media/metadata.js";
export { CompleteImageContainerInspector } from "./media/image-container.js";

// Accounts
export * from "./accounts/use-cases.js";
export * from "./accounts/api-tokens.js";
export * from "./accounts/email.js";
export * from "./accounts/oauth.js";
export * from "./accounts/import-tokens.js";
export * from "./accounts/settings.js";

// Backup
export * from "./backup/coordinator.js";
export * from "./backup/use-cases.js";

// Builds
export * from "./builds/export-pages.js";
export * from "./builds/use-cases.js";
export * from "./builds/tracker.js";

// Outbox
export * from "./outbox/retry-policy.js";
export * from "./outbox/dispatchers.js";
export {
  MEDIA_DELETE_REQUESTED,
  SITE_BUILD_REQUESTED,
  createOutboxDispatchers,
} from "./outbox/registered-dispatchers.js";

// Configuration
export * from "./configuration/limits.js";
export * from "./configuration/types.js";
export * from "./configuration/fields.js";
export * from "./configuration/structure-diff.js";
export * from "./configuration/structure-hints.js";
export * from "./configuration/evidence.js";
export * from "./configuration/migration.js";
export { configurationSyncLinkRewrites } from "./configuration/links.js";
export { contentSyncActor } from "./configuration/model-state.js";
export * from "./configuration/plan.js";
export * from "./configuration/report.js";
export * from "./configuration/apply.js";

// Preview
export * from "./preview/admission.js";
export { PreviewFrozenInputs } from "./preview/frozen-inputs.js";
export * from "./preview/capture.js";
export * from "./preview/maintenance.js";
export * from "./preview/manifest.js";
export * from "./preview/artifacts.js";
export * from "./preview/delivery-maintenance.js";

export type * from "./ports/publication-groups.js";
export * from "./content/publication-group-access.js";
export {
  preparePublicationGroupAdmission,
  MAX_PUBLICATION_SELECTION,
} from "./content/publication-selection.js";
export {
  PublicationScheduleUseCases,
  scheduleReplay,
  type ManageAppointment,
} from "./content/schedule-management.js";
export { deliverPublicationSchedule } from "./content/schedule-delivery.js";
export { processPublicationSchedule } from "./content/schedule-processor.js";
export { processPublicationMember, advancePublicationGroup } from "./content/publication-member.js";
export { PublicationPrerequisiteError } from "./content/publication-prerequisite.js";
