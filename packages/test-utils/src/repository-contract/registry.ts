import { cases as trashGroupMembers } from "./entries/trash-group-members.js";
import { cases as trashGroupEmpty } from "./entries/trash-group-empty.js";
import { cases as trashGroupClosure } from "./entries/trash-group-closure.js";
import { cases as trashGroupReview } from "./entries/trash-group-review.js";
import { cases as scheduleRecovery } from "./entries/schedule-recovery.js";
import { cases as scheduledPublication } from "./entries/scheduled-publication.js";
import { cases as scheduleReads } from "./entries/schedule-reads.js";
import { cases as publicationSchedules } from "./entries/publication-schedules.js";
import { cases as publicationGroups } from "./entries/publication-groups.js";
import { cases as run0 } from "./builds/dispatch.js";
import { cases as run1 } from "./sync/apply.js";
import { cases as run2 } from "./entries/publication.js";
import { cases as run3 } from "./entries/lifecycle.js";
import { cases as run4 } from "./entries/listing.js";
import { cases as run5 } from "./builds/diagnostics.js";
import { cases as run6 } from "./entries/publication-failures.js";
import { cases as run7 } from "./media/bulk-reads.js";
import { cases as referenceSync } from "./sync/entry-references.js";
import { cases as trashSync } from "./sync/trash.js";
import { cases as run8 } from "./sync/evolution.js";
import { cases as run9 } from "./sync/block-migrations.js";
import { cases as run10 } from "./entries/envelope.js";
import { cases as run11 } from "./sync/nested.js";
import { cases as run12 } from "./sync/projection-only.js";
import { cases as run13 } from "./delivery/build-export.js";
import { cases as run14 } from "./sync/list-migrations.js";
import { cases as run15 } from "./links/projections.js";
import { cases as entryReferences } from "./links/entry-references.js";
import { cases as trashReferences } from "./links/trash-references.js";
import { cases as run16 } from "./links/removal.js";
import { cases as run17 } from "./delivery/queries.js";
import { cases as run18 } from "./media/tags.js";
import { cases as mediaUploads } from "./media/uploads.js";
import { cases as run19 } from "./media/import-lookups.js";
import { cases as mediaCatalog } from "./media/catalog.js";
import { cases as trashMedia } from "./media/trash.js";
import { cases as globalsSeo } from "./entries/globals-seo.js";
import { cases as conditional } from "./entries/conditional.js";
import { cases as resultParity } from "./entries/result-parity.js";
import { cases as claimCap } from "./builds/claim-cap.js";
import { cases as enqueue } from "./builds/enqueue.js";
import { cases as registeredClaims } from "./builds/registered-claims.js";

import { cases as routeLess } from "./entries/route-less.js";
import { cases as retention } from "./entries/retention.js";
import { cases as trashVisibility } from "./entries/trash-visibility.js";
import { cases as trashList } from "./entries/trash-list.js";
import { cases as trashMove } from "./entries/trash-move.js";
import { cases as trashRecovery } from "./entries/trash-recovery.js";
import { cases as attribution } from "./entries/attribution.js";
import { cases as previewAdmission } from "./preview/admission.js";
import { cases as previewCapture } from "./preview/capture.js";
import { cases as previewExecution } from "./preview/execution.js";
import { cases as previewInvalidation } from "./preview/invalidation.js";
import { cases as previewMaintenance } from "./preview/maintenance.js";
import { cases as previewBudgets } from "./preview/budgets.js";
import { cases as publishedReads } from "./delivery/published-reads.js";
import { cases as publishedBudget } from "./delivery/published-budget.js";
import type { RepositoryContractCase } from "./shared.js";

export const contentRepositoryContractCases: readonly RepositoryContractCase[] = Object.freeze([
  ...run0,
  ...run1,
  ...run2,
  ...run3,
  ...run4,
  ...run5,
  ...run6,
  ...run7,
  ...run8,
  ...run9,
  ...referenceSync,
  ...mediaCatalog,
  ...globalsSeo,
  ...run10,
  ...run11,
  ...run12,
  ...run13,
  ...run14,
  ...run15,
  ...entryReferences,
  ...run16,
  ...run17,
  ...run18,
  ...mediaUploads,
  ...run19,
  ...conditional,
  ...resultParity,
  ...claimCap,
  ...enqueue,
  ...registeredClaims,

  ...routeLess,
  ...retention,
  ...trashVisibility,
  ...trashList,
  ...trashSync,
  ...attribution,
  ...previewAdmission,
  ...previewCapture,
  ...previewExecution,
  ...previewInvalidation,
  ...previewMaintenance,
  ...previewBudgets,
  ...publishedReads,
  ...publishedBudget,
  ...publicationGroups,
  ...publicationSchedules,
  ...scheduleReads,
  ...scheduledPublication,
  ...scheduleRecovery,
  ...trashMove,
  ...trashRecovery,
  ...trashReferences,
  ...trashMedia,
  ...trashGroupReview,
  ...trashGroupMembers,
  ...trashGroupEmpty,
  ...trashGroupClosure,
]);
