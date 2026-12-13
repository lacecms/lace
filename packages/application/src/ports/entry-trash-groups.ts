import type { ActorId, ContentEntryId, ContentModelKey, UnixMilliseconds } from "@lacecms/domain";
import type { CursorPage, CursorPageInput } from "../shared/pagination.js";
import type { BuildQueueReceipt } from "./builds.js";
import type {
  MoveToTrashCommand,
  RestoreTrashEntryCommand,
  TrashEntryRevision,
  TrashRestoreWarning,
} from "./entry-trash.js";
import type {
  TrashGroupAccess,
  TrashGroupAction,
  TrashMoveReviewRow,
} from "./entry-trash-reviews.js";
import type { OutboxEventRequest } from "./outbox.js";

export interface TrashGroupLease {
  readonly groupId: string;
  readonly actorId: ActorId;
  readonly action: TrashGroupAction;
  readonly generation: number;
  readonly expiresAt: UnixMilliseconds;
}

export interface TrashGroupMember extends TrashEntryRevision {
  readonly ordinal: number;
  readonly modelKey: ContentModelKey;
  readonly title: string;
}

export type TrashGroupWork =
  | {
      readonly action: "move";
      readonly member: TrashGroupMember & TrashMoveReviewRow;
      readonly expectedGraphRevision: number;
    }
  | { readonly action: "restore" | "purge"; readonly member: TrashGroupMember }
  | {
      readonly action: "empty";
      readonly member: TrashGroupMember & { readonly moveSequence: number };
    };

/** Group purges are bound to admitted review consent and, for Empty trash, a move sequence. */
export type TrashGroupTransition =
  | {
      readonly action: "move";
      readonly work: Extract<TrashGroupWork, { readonly action: "move" }>;
      readonly command: MoveToTrashCommand & { readonly events: readonly [] };
    }
  | {
      readonly action: "restore";
      readonly member: TrashGroupMember;
      readonly command: RestoreTrashEntryCommand;
    }
  | Extract<TrashGroupWork, { readonly action: "empty" }>
  | { readonly action: "purge"; readonly member: TrashGroupMember };

export type TrashGroupFailureReason =
  | "AUTHORIZATION_DENIED"
  | "CONTENT_INVALID_STATE"
  | "CONTENT_LINKS_IN_USE"
  | "CONTENT_LINK_IMPACT_CHANGED"
  | "CONTENT_REFERENCE_IMPACT_CHANGED"
  | "CONTENT_REFERENCES_IN_USE"
  | "CONTENT_REFERENCE_REVIEW_REQUIRED"
  | "CONTENT_REVISION_CONFLICT"
  | "ENTRY_MISSING"
  | "RETRY_EXHAUSTED";

export type TrashGroupItem = TrashGroupMember &
  (
    | { readonly status: "pending" | "skipped" | "purged" }
    | { readonly status: "moved"; readonly removedPublicVersion: number | null }
    | { readonly status: "restored"; readonly warnings: readonly TrashRestoreWarning[] }
    | { readonly status: "failed"; readonly reason: TrashGroupFailureReason }
  );

export interface TrashGroupPage extends CursorPage<TrashGroupItem> {
  readonly groupId: string;
  readonly action: TrashGroupAction;
  readonly total: number;
  readonly counts: Readonly<Record<TrashGroupItem["status"], number>>;
  readonly closedAt: UnixMilliseconds | null;
  readonly build: BuildQueueReceipt | null;
}

export interface TrashGroupReadPort {
  findTrashGroupByKey(
    access: TrashGroupAccess,
    requestKey: string,
    now: UnixMilliseconds,
  ): Promise<{ readonly groupId: string } | null>;
  readTrashGroup(
    access: TrashGroupAccess,
    groupId: string,
    page: CursorPageInput,
    now: UnixMilliseconds,
  ): Promise<TrashGroupPage | null>;
}

export type TrashGroupClosure =
  | { readonly status: "closed"; readonly build: BuildQueueReceipt | null }
  | { readonly status: "not-closed" };

export interface TrashGroupWorkerPort {
  dueTrashGroups(now: UnixMilliseconds, limit: number): Promise<readonly string[]>;
  claimTrashGroup(groupId: string, now: UnixMilliseconds): Promise<TrashGroupLease | null>;
  releaseTrashGroup(lease: TrashGroupLease, now: UnixMilliseconds): Promise<boolean>;
  /** Advances bounded sequence windows for Empty trash. Excludes later arrivals. */
  nextTrashMember(lease: TrashGroupLease, now: UnixMilliseconds): Promise<TrashGroupWork | null>;
  /** Rechecks live authority, lease and review guards and commits the transition and result together. */
  commitTrashMember(
    lease: TrashGroupLease,
    transition: TrashGroupTransition,
    now: UnixMilliseconds,
  ): Promise<TrashGroupItem | null>;
  failTrashMember(
    lease: TrashGroupLease,
    entryId: ContentEntryId,
    reason: TrashGroupFailureReason,
    now: UnixMilliseconds,
  ): Promise<TrashGroupItem | null>;
  retryTrashMember(
    lease: TrashGroupLease,
    entryId: ContentEntryId,
    now: UnixMilliseconds,
  ): Promise<TrashGroupItem | null>;
  /** Fenced closure consumes durable public-removal obligations and emits at most one build. */
  closeTrashGroup(
    lease: TrashGroupLease,
    event: Extract<OutboxEventRequest, { readonly type: "site.build.requested" }>,
    now: UnixMilliseconds,
  ): Promise<TrashGroupClosure>;
  pruneTrashReviews(now: UnixMilliseconds, limit: number): Promise<number>;
  pruneTrashGroupResults(now: UnixMilliseconds, limit: number): Promise<number>;
}
