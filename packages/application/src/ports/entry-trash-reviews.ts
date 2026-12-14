import type {
  ActorId,
  ContentEntryId,
  ContentModelKey,
  ContentSnapshotId,
  UnixMilliseconds,
} from "@lacecms/domain";
import type { TrashEntryRevision } from "./entry-trash.js";
import type { LinkImpactAcknowledgment } from "./links.js";
import type { ReferenceImpactAcknowledgment } from "./references.js";

export type TrashGroupAction = "move" | "restore" | "purge" | "empty";

export type TrashReviewScope =
  | {
      readonly action: "move";
      readonly modelKey: ContentModelKey;
      readonly selection: readonly TrashEntryRevision[];
    }
  | {
      readonly action: "restore" | "purge";
      readonly selection: readonly TrashEntryRevision[];
    }
  | { readonly action: "empty" };

/** Authorization travels with lookups so adapters can scope reads before returning review data. */
export interface TrashGroupAccess {
  readonly actorId: ActorId;
  readonly allowedActions: readonly TrashGroupAction[];
  readonly canMovePublished: boolean;
}

export interface TrashReviewedEntry extends TrashEntryRevision {
  readonly title: string;
  readonly modelKey: ContentModelKey;
}

/** Compact per-source evidence for equality checks after known earlier removals. */
export interface TrashMoveSourceEvidence {
  readonly targetId: ContentEntryId;
  readonly kind: "typed-reference" | "url-link";
  readonly entryId: ContentEntryId;
  readonly snapshotId: ContentSnapshotId;
  readonly phase: "draft" | "published";
  readonly locationsHash: string;
  readonly usageCount: number;
  readonly deliveredCount: number;
}

export interface TrashMoveReviewRow extends TrashReviewedEntry {
  readonly publishedSnapshotId: ContentSnapshotId | null;
  readonly typedReferences: {
    readonly publishedBlockerCount: number;
    readonly draftUseCount: number;
    readonly receipt?: string;
  };
  readonly urlLinks: {
    readonly publishedVisibleCount: number;
    readonly publishedHiddenCount: number;
    readonly draftUseCount: number;
    readonly receipt: string;
  };
}

/** The count and sequence ceiling come from the same membership snapshot. */
export interface TrashMembershipEvidence {
  readonly count: number;
  readonly membershipVersion: number;
  readonly sequenceCeiling: number;
}

interface TrashReviewIdentity {
  readonly reviewId: string;
  readonly expiresAt: UnixMilliseconds;
}

export type TrashReview = TrashReviewIdentity &
  (
    | {
        readonly action: "move";
        readonly modelKey: ContentModelKey;
        readonly rows: readonly TrashMoveReviewRow[];
        readonly graphRevision: number;
        readonly draftCount: number;
        readonly publishedCount: number;
      }
    | { readonly action: "restore" | "purge"; readonly rows: readonly TrashReviewedEntry[] }
    | { readonly action: "empty"; readonly membership: TrashMembershipEvidence }
  );

export interface TrashGroupAcknowledgment {
  readonly entryId: ContentEntryId;
  readonly draftReferences?: ReferenceImpactAcknowledgment;
  readonly publishedLinks?: LinkImpactAcknowledgment;
}

export interface ConfirmTrashGroup {
  readonly reviewId: string;
  readonly requestKey: string;
  readonly confirmed: true;
  readonly confirmation?: "DELETE";
  readonly acknowledgments?: readonly TrashGroupAcknowledgment[];
}

export type TrashReviewOutcome =
  | { readonly status: "reviewed"; readonly review: TrashReview }
  | { readonly status: "invalid" | "forbidden" | "stale" };

export type TrashAdmissionOutcome =
  | { readonly status: "accepted" | "replayed"; readonly groupId: string }
  | { readonly status: "invalid" | "forbidden" | "expired" | "stale" | "key-conflict" };

export interface TrashReviewPort {
  /** Records an actor-bound review without mutating content. */
  reviewTrash(
    access: TrashGroupAccess,
    scope: TrashReviewScope,
    timing: { readonly now: UnixMilliseconds; readonly expiresAt: UnixMilliseconds },
  ): Promise<TrashReviewOutcome>;
  /** Checks an identical authorized replay before review expiry and admits atomically. */
  admitTrashGroup(
    access: TrashGroupAccess,
    input: ConfirmTrashGroup,
    now: UnixMilliseconds,
  ): Promise<TrashAdmissionOutcome>;
}
