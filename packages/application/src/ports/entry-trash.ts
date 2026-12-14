import type {
  Actor,
  ContentEntry,
  ContentEntryId,
  ContentModelKey,
  ContentSnapshotId,
  UnixMilliseconds,
} from "@lacecms/domain";
import type { ActorSummary } from "../shared/actors.js";
import type { CursorPage, CursorPageInput } from "../shared/pagination.js";
import type { BuildQueueReceipt } from "./builds.js";
import type { DeleteContentEntryInput } from "./content.js";

/** Identifies one reviewed draft revision, even across moves within one clock tick. */
export interface TrashEntryRevision {
  readonly entryId: ContentEntryId;
  readonly expectedRevision: number;
}

export interface TrashListQuery extends CursorPageInput {
  readonly modelKey?: ContentModelKey;
  readonly q?: string;
}

export interface TrashListItem {
  readonly entryId: ContentEntryId;
  readonly modelKey: ContentModelKey;
  readonly modelLabel: string;
  readonly title: string;
  readonly revision: number;
  readonly deletedBy: ActorSummary;
  readonly deletedAt: UnixMilliseconds;
  readonly purgeAt: UnixMilliseconds | null;
}

export interface TrashListPage extends CursorPage<TrashListItem> {
  /** All currently retained entries across all collections. */
  readonly total: number;
}

export interface TrashReadPort {
  listTrash(query: TrashListQuery): Promise<TrashListPage>;
}

/** Uses the removal guards and makes observed absence of a publication explicit. */
export interface MoveToTrashCommand extends Omit<
  DeleteContentEntryInput,
  "expectedPublishedSnapshotId"
> {
  readonly expectedPublishedSnapshotId: ContentSnapshotId | null;
  readonly purgeAt: UnixMilliseconds | null;
}

export interface RestoreTrashEntryCommand extends TrashEntryRevision {
  readonly restoredBy: Actor;
  readonly restoredAt: UnixMilliseconds;
}

/** The exact saved title and revision are verified together inside the write guard. */
export interface PurgeTrashEntryCommand extends TrashEntryRevision {
  readonly confirmation: string;
  readonly purgedBy: Actor;
  readonly purgedAt: UnixMilliseconds;
}

export interface TrashRestoreWarning {
  readonly path: string;
  readonly targetId: ContentEntryId;
  readonly reason: "unavailable-reference";
}

type TrashEntryDenial =
  | { readonly status: "missing" }
  | { readonly status: "stale" }
  | { readonly status: "forbidden" };

export type MoveToTrashOutcome =
  | {
      readonly status: "moved";
      readonly revision: number;
      readonly build: BuildQueueReceipt | null;
    }
  | TrashEntryDenial;

export type RestoreTrashEntryOutcome =
  | {
      readonly status: "restored";
      readonly entry: ContentEntry & { readonly published?: never };
      readonly warnings: readonly TrashRestoreWarning[];
    }
  | { readonly status: "incompatible-model" | "invalid-graph" }
  | TrashEntryDenial;

export type PurgeTrashEntryOutcome =
  | { readonly status: "purged" | "confirmation-mismatch" }
  | TrashEntryDenial;

/** Adapters recheck membership, revision, actor authority and applicable impact at commit. */
export interface TrashCommandPort {
  moveToTrash(command: MoveToTrashCommand): Promise<MoveToTrashOutcome>;
  restoreTrashEntry(command: RestoreTrashEntryCommand): Promise<RestoreTrashEntryOutcome>;
  purgeTrashEntry(command: PurgeTrashEntryCommand): Promise<PurgeTrashEntryOutcome>;
}

export interface DueTrashEntry extends TrashEntryRevision {
  readonly purgeAt: UnixMilliseconds;
}

export interface PurgeDueTrashEntryCommand extends DueTrashEntry {
  readonly now: UnixMilliseconds;
}

/** Internal cleanup. Call only under enabled policy, rechecking identity and deadline at commit. */
export interface TrashExpiryPort {
  listDueTrash(now: UnixMilliseconds, limit: number): Promise<readonly DueTrashEntry[]>;
  purgeDueTrashEntry(command: PurgeDueTrashEntryCommand): Promise<"purged" | "skipped">;
}
