// Directory dependencies: shared ← access, media, builds ← content; backup; preview.
export type { ContentModelKind, ModelKindDescriptor, ResolvedModelKind } from "@lacecms/content";
export {
  CONTENT_MODEL_KINDS,
  LaceError,
  isContentModelKind,
  isContentSlug,
  modelKindDescriptor,
  modelKindDescriptors,
  resolveModelKind,
} from "@lacecms/content";

export const packageName = "@lacecms/domain";

// shared (`shared/failures.ts` is internal and never re-exported)
export * from "./shared/brands.js";
export * from "./shared/errors.js";
export * from "./backup/state.js";

// access
export * from "./access/actors.js";
export * from "./access/permissions.js";
export * from "./access/errors.js";
export * from "./access/display-name.js";

// media
export * from "./media/metadata.js";

// builds
export * from "./builds/diagnostics.js";
export * from "./builds/status.js";
export * from "./builds/state.js";
export * from "./builds/export-errors.js";

// preview
export * from "./preview/state.js";
export * from "./preview/artifacts.js";

// content
export * from "./content/routes.js";
export {
  BLOCK_POSITION_STEP,
  BlockOrderError,
  assertOrderedBlockPositions,
  planBlockPosition,
  normalizeBlockPositions,
} from "./content/blocks.js";
export type { ContentBlock, ContentBlockInput, BlockPositionPlan } from "./content/blocks.js";
export * from "./content/collection-queries.js";
export * from "./content/seo.js";
export * from "./content/entries.js";
export * from "./content/synchronization.js";
