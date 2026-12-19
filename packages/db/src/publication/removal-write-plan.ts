import { invalidatePreviews } from "../write-plan/preview-invalidation.js";
import { cancelPendingSchedule } from "./schedule-cancellation.js";
import { activeEntrySql, trashSessionAuthority } from "../shared/entry-membership.js";
import {
  decodeLinkImpactReceipt,
  decodeReferenceImpactReceipt,
  dispatcherEventId,
  referenceImpactChanged,
  trashPurgeDeadline,
} from "@lacecms/application";
import type {
  DeleteContentEntryInput,
  LinkImpactAcknowledgment,
  LinkImpactAction,
  LinkImpactEvidence,
  MoveToTrashOutcome,
  ReferenceImpactAcknowledgment,
  UnpublishContentEntryCommand,
} from "@lacecms/application";
import { DomainError, LaceError } from "@lacecms/domain";
import type { ContentEntry } from "@lacecms/domain";
import {
  publicationBuildStatements,
  publicStateIncrementStatement,
} from "../write-plan/build-enqueue.js";
import { enqueueRequests } from "../write-plan/enqueue-events.js";
import { unpublicationScope } from "../content/snapshots.js";
import { linkRemovalCondition } from "../links/reader.js";
import {
  incomingUsageSql,
  LINK_IMPACT_EVIDENCE_SQL,
  REFERENCE_IMPACT_EVIDENCE_SQL,
} from "../links/impact-evidence.js";
import type { ImpactEvidenceRow } from "../links/impact-evidence.js";
import { BUMP_INTERNAL_LINK_GRAPH_SQL } from "../links/statements.js";
import { PUBLICATION_IDEMPOTENCY_TTL_MS } from "../shared/limits.js";
import type {
  WritePlan,
  WritePlanGuard,
  WritePlanResult,
  WritePlanSql,
  WritePlanStatement,
} from "../write-plan/plan.js";
import {
  LIVE_IDEMPOTENCY_RECORD_SQL,
  NO_LIVE_IDEMPOTENCY_RECORD_SQL,
  deleteExpiredIdempotencyRecordStatement,
} from "./idempotency.js";

type RemovalMiss =
  | { readonly kind: "replay"; readonly requestHash: string; readonly responseJson: string }
  | { readonly kind: "missing" | "not_published" | "publication" | "revision" }
  | { readonly kind: "forbidden" | "singleton" }
  | { readonly kind: "impact"; readonly error: DomainError };

type RemovalInput = {
  readonly entryId: string;
  readonly action: LinkImpactAction;
  readonly actorId: string;
  readonly acknowledgment: LinkImpactAcknowledgment | undefined;
  readonly referenceAcknowledgment?: ReferenceImpactAcknowledgment | undefined;
  readonly expectedPublished: string | null;
  readonly expectedRevision?: number;
};

function matchesReceiptScope(evidence: LinkImpactEvidence, input: RemovalInput): boolean {
  return (
    evidence.targetId === input.entryId &&
    evidence.action === input.action &&
    evidence.actorId === input.actorId
  );
}

function receiptGuard(evidence: LinkImpactEvidence): WritePlanSql {
  return {
    sql: `(select revision from content_link_state where singleton_key=1)=?
      and exists(select 1 from content_entries e join content_snapshots d on d.id=e.draft_snapshot_id
        where e.id=? and ${activeEntrySql("e")} and d.revision=? and e.published_snapshot_id is ?)`,
    params: [
      evidence.graphRevision,
      evidence.targetId,
      evidence.draftRevision,
      evidence.publishedSnapshotId,
    ],
  };
}

function urlImpactGuard(input: RemovalInput): WritePlanSql {
  if (input.acknowledgment === undefined)
    return {
      sql: `not exists(${incomingUsageSql("url", "published")})`,
      params: [input.entryId, input.entryId, input.action],
    };
  try {
    const evidence = decodeLinkImpactReceipt(input.acknowledgment.receipt);
    if (
      input.acknowledgment.acknowledgePublishedLinks === true &&
      matchesReceiptScope(evidence, input)
    )
      return receiptGuard(evidence);
  } catch {
    // Diagnostics classify the invalid receipt if admission misses.
  }
  return { sql: "0", params: [] };
}

function referenceReviewGuard(input: RemovalInput): WritePlanSql {
  if (input.action === "unpublish") return { sql: "1", params: [] };
  if (input.referenceAcknowledgment === undefined)
    return {
      sql: `not exists(${incomingUsageSql("reference", "draft")})`,
      params: [input.entryId, input.entryId],
    };
  try {
    const evidence = decodeReferenceImpactReceipt(input.referenceAcknowledgment.receipt);
    if (
      input.referenceAcknowledgment.acknowledgeDraftReferences === true &&
      matchesReceiptScope(evidence, input)
    )
      return receiptGuard(evidence);
  } catch {
    // Diagnostics classify the invalid receipt if admission misses.
  }
  return { sql: "0", params: [] };
}

function assertReferenceRemoval(row: ImpactEvidenceRow | undefined, input: RemovalInput): void {
  if (row?.has_published_usages === 1)
    throw new DomainError(
      "CONTENT_REFERENCES_IN_USE",
      "Published references use this entry. Remove or replace them and republish the sources.",
    );
  if (input.action === "unpublish") return;
  const acknowledgment = input.referenceAcknowledgment;
  if (acknowledgment === undefined) {
    if (row?.has_draft_usages === 1)
      throw new DomainError(
        "CONTENT_REFERENCE_REVIEW_REQUIRED",
        "Saved drafts reference this entry. Review and acknowledge the draft usages before deletion.",
      );
    return;
  }
  const evidence = decodeReferenceImpactReceipt(acknowledgment.receipt);
  if (
    acknowledgment.acknowledgeDraftReferences !== true ||
    !matchesReceiptScope(evidence, input) ||
    evidence.graphRevision !== row?.graph_revision ||
    evidence.draftRevision !== row.draft_revision ||
    evidence.publishedSnapshotId !== row.published_snapshot_id
  )
    throw referenceImpactChanged();
}

function guardParts(
  input: RemovalInput,
  replay?: { scope: string; key: string; now: number },
  moveAuthority?: WritePlanSql,
) {
  const linkImpact = urlImpactGuard(input);
  const referenceReview = referenceReviewGuard(input);
  const blockers = incomingUsageSql("reference", "published");
  const publication = {
    sql: `exists(select 1 from content_entries e join content_snapshots d on d.id=e.draft_snapshot_id
      where e.id=? and ${activeEntrySql("e")} and e.published_snapshot_id is ?`,
    params: [input.entryId, input.expectedPublished],
  };
  const revision =
    input.expectedRevision === undefined
      ? { sql: ")", params: [] }
      : { sql: " and d.revision=?)", params: [input.expectedRevision] };
  const collection = "e.singleton_key is null and m.kind='collection'";
  const moveTarget =
    moveAuthority === undefined
      ? { sql: "1", params: [] }
      : {
          sql: `(${moveAuthority.sql}) and exists(select 1 from content_entries e
          join content_models m on m.key=e.model_key
          where e.id=? and ${collection}) and ? < 9007199254740991`,
          params: [...moveAuthority.params, input.entryId, input.expectedRevision],
        };
  const noReplay =
    replay === undefined
      ? { sql: "1", params: [] }
      : { sql: NO_LIVE_IDEMPOTENCY_RECORD_SQL, params: [replay.scope, replay.key, replay.now] };
  return {
    admission: {
      sql: `${publication.sql}${revision.sql} and (${moveTarget.sql}) and not exists(${blockers})
        and (${referenceReview.sql}) and (${linkImpact.sql}) and (${noReplay.sql})`,
      params: [
        ...publication.params,
        ...revision.params,
        ...moveTarget.params,
        input.entryId,
        input.entryId,
        ...referenceReview.params,
        ...linkImpact.params,
        ...noReplay.params,
      ],
    },
    diagnostics: {
      state: {
        sql: `select e.id,e.published_snapshot_id,(${collection}) as collection from content_entries e
          join content_models m on m.key=e.model_key
          where e.id=? and ${activeEntrySql("e")}`,
        params: [input.entryId],
      },
      impact: {
        sql: LINK_IMPACT_EVIDENCE_SQL,
        params: [input.entryId, input.entryId, input.action, input.entryId],
      },
      references: {
        sql: REFERENCE_IMPACT_EVIDENCE_SQL,
        params: [input.entryId, input.entryId, input.entryId, input.entryId, input.entryId],
      },
      ...(moveAuthority === undefined
        ? {}
        : {
            authority: {
              sql: `select (${moveAuthority.sql}) as allowed`,
              params: moveAuthority.params,
            },
          }),
      ...(replay === undefined
        ? {}
        : {
            replay: {
              sql: `${LIVE_IDEMPOTENCY_RECORD_SQL}
                and not exists(select 1 from content_entries where id=? and not (${activeEntrySql()}))`,
              params: [replay.scope, replay.key, replay.now, input.entryId],
            },
          }),
    },
    diagnose: (rows: Readonly<Record<string, readonly unknown[]>>): RemovalMiss => {
      if (
        moveAuthority !== undefined &&
        (rows.authority?.[0] as { allowed: number } | undefined)?.allowed !== 1
      )
        return { kind: "forbidden" };
      const prior = rows.replay?.[0] as { request_hash: string; response_json: string } | undefined;
      if (prior !== undefined)
        return {
          kind: "replay",
          requestHash: prior.request_hash,
          responseJson: prior.response_json,
        };
      const state = rows.state?.[0] as
        | { id: string; published_snapshot_id: string | null; collection: number }
        | undefined;
      if (state === undefined) return { kind: "missing" };
      if (moveAuthority !== undefined && state.collection !== 1) return { kind: "singleton" };
      if (input.action === "unpublish" && state.published_snapshot_id === null)
        return { kind: "not_published" };
      if (state.published_snapshot_id !== input.expectedPublished) return { kind: "publication" };
      // Preserve removal evidence errors before the deletion revision conflict.
      const row = rows.impact?.[0] as ImpactEvidenceRow | undefined;
      try {
        assertReferenceRemoval(rows.references?.[0] as ImpactEvidenceRow | undefined, input);
        linkRemovalCondition(row, input.entryId, input.action, input.actorId, input.acknowledgment);
      } catch (error) {
        if (error instanceof DomainError) return { kind: "impact", error };
        throw error;
      }
      return { kind: "revision" };
    },
  };
}

export function unpublishWritePlan(
  input: UnpublishContentEntryCommand,
  entry: ContentEntry | null,
  eventIds: readonly string[],
): WritePlan<RemovalMiss> {
  const idem = input.idempotency;
  const scope = idem === undefined ? undefined : unpublicationScope(input.entryId, idem.actorId);
  const removal: RemovalInput = {
    entryId: input.entryId,
    action: "unpublish",
    actorId: input.unpublishedBy.id,
    acknowledgment: input.linkImpact,
    expectedPublished: input.expectedPublishedSnapshotId,
  };
  const guard = guardParts(
    removal,
    idem === undefined ? undefined : { scope: scope!, key: idem.key, now: input.unpublishedAt },
  );
  const committed =
    entry === null
      ? null
      : Object.freeze({
          draft: entry.draft,
          id: entry.id,
          model: entry.model,
        });
  return {
    ...guard,
    statements: (g) => {
      const s: WritePlanStatement[] = [
        {
          sql: `${BUMP_INTERNAL_LINK_GRAPH_SQL} and ${g.sql}`,
          params: [JSON.stringify([input.expectedPublishedSnapshotId]), ...g.params],
        },
        {
          checkpoint: "unpublish.route",
          sql: `delete from published_routes where entry_id=? and ${g.sql}`,
          params: [input.entryId, ...g.params],
        },
        {
          sql: `update content_entries set published_snapshot_id=null,updated_at=? where id=? and ${g.sql}`,
          params: [input.unpublishedAt, input.entryId, ...g.params],
          expectedChanges: 1,
        },
        publicStateIncrementStatement(g, input.unpublishedAt),
        ...publicationBuildStatements(input.events, eventIds, g),
        cancelPendingSchedule(input.entryId, "unpublished", input.unpublishedAt, g),
      ];
      if (idem !== undefined) {
        const expired = deleteExpiredIdempotencyRecordStatement(
          scope!,
          idem.key,
          input.unpublishedAt,
          g.sql,
        );
        s.push(
          { sql: expired.sql, params: [...expired.params, ...g.params] },
          {
            sql: `insert into idempotency_records (scope,key,request_hash,response_json,created_at,expires_at) select ?,?,?,?,?,? where ${g.sql}`,
            params: [
              scope,
              idem.key,
              idem.fingerprint,
              JSON.stringify(committed),
              input.unpublishedAt,
              input.unpublishedAt + PUBLICATION_IDEMPOTENCY_TTL_MS,
              ...g.params,
            ],
          },
        );
      }
      s.push({
        checkpoint: "unpublish.snapshot",
        sql: `delete from content_snapshots where id=? and ${g.sql}`,
        params: [input.expectedPublishedSnapshotId, ...g.params],
        expectedChanges: 1,
      });
      return s;
    },
  };
}

export function deleteEntryWritePlan(
  input: DeleteContentEntryInput,
  eventIds: readonly string[],
): WritePlan<RemovalMiss> {
  const expectedPublished = input.expectedPublishedSnapshotId ?? null;
  const removal: RemovalInput = {
    entryId: input.entryId,
    action: "delete",
    actorId: input.deletedBy.id,
    acknowledgment: input.linkImpact,
    referenceAcknowledgment: input.referenceImpact,
    expectedPublished,
    expectedRevision: input.expectedRevision,
  };
  const guard = guardParts(
    removal,
    undefined,
    trashSessionAuthority(
      input.deletedBy,
      expectedPublished === null ? ["content:write"] : ["content:write", "content:publish"],
    ),
  );
  const purgeAt =
    input.purgeAt === undefined ? trashPurgeDeadline(undefined, input.deletedAt) : input.purgeAt;
  assertRemovalBuild(input, expectedPublished);
  return {
    ...guard,
    statements: (g) =>
      moveTrashStatements(
        {
          entryId: input.entryId,
          actorId: input.deletedBy.id,
          deletedAt: input.deletedAt,
          purgeAt,
        },
        expectedPublished,
        g,
        (fence) => enqueueRequests(input.events, eventIds, fence, true),
      ),
  };
}

/** Both move paths remove the same state. Only standalone moves enqueue here. */
export function moveTrashStatements(
  input: {
    readonly entryId: string;
    readonly actorId: string;
    readonly deletedAt: number;
    readonly purgeAt: number | null;
  },
  expectedPublished: string | null,
  g: WritePlanGuard,
  buildStatements: (guard: WritePlanGuard) => readonly WritePlanStatement[] = () => [],
): readonly WritePlanStatement[] {
  const s: WritePlanStatement[] = [];
  if (expectedPublished !== null) {
    s.push({
      checkpoint: "delete.route",
      sql: `delete from published_routes where entry_id=? and ${g.sql}`,
      params: [input.entryId, ...g.params],
    });
  }
  s.push(
    {
      checkpoint: "trash.membership",
      sql: `update entry_trash_state set version=version+1 where singleton_key=1 and ${g.sql}`,
      params: g.params,
      expectedChanges: 1,
    },
    {
      checkpoint: "trash.draft",
      sql: `update content_snapshots set revision=revision+1
        where id=(select draft_snapshot_id from content_entries where id=?) and ${g.sql}`,
      params: [input.entryId, ...g.params],
      expectedChanges: 1,
    },
    {
      sql: `update content_link_state set revision=revision+1 where singleton_key=1 and ${g.sql}`,
      params: g.params,
      expectedChanges: 1,
    },
    cancelPendingSchedule(input.entryId, "trashed", input.deletedAt, g),
    {
      checkpoint: "delete.entry",
      sql: `update content_entries set published_snapshot_id=null, deleted_at=?, deleted_by=?,
        purge_at=?, trash_sequence=(select version from entry_trash_state where singleton_key=1)
        where id=? and ${g.sql}`,
      params: [input.deletedAt, input.actorId, input.purgeAt, input.entryId, ...g.params],
      expectedChanges: 1,
    },
  );
  if (expectedPublished !== null) {
    s.push(
      {
        checkpoint: "delete.snapshot",
        sql: `delete from content_snapshots where id=? and entry_id=? and ${g.sql}`,
        params: [expectedPublished, input.entryId, ...g.params],
        expectedChanges: 1,
      },
      publicStateIncrementStatement(g, input.deletedAt),
      ...buildStatements(g),
    );
  }
  s.push(invalidatePreviews("entry", input.entryId, input.deletedAt, g));
  return s;
}

function assertRemovalBuild(
  input: DeleteContentEntryInput,
  expectedPublished: string | null,
): void {
  const [event] = input.events;
  if (expectedPublished === null && input.events.length === 0) return;
  if (
    expectedPublished !== null &&
    input.events.length === 1 &&
    event?.type === "site.build.requested" &&
    event.payload.reason === "publication" &&
    event.payload.publishedSnapshotId === expectedPublished &&
    event.payload.requestedBy === input.deletedBy.id &&
    event.payload.requestedAt === input.deletedAt
  )
    return;
  throw new DomainError("CONTENT_INVALID_STATE", "Invalid build request for removal.");
}

export function trashMoveOutcome(
  input: DeleteContentEntryInput,
  result: WritePlanResult<RemovalMiss>,
): MoveToTrashOutcome {
  if (result.kind === "rejected") {
    const { reason } = result;
    if (reason.kind === "missing" || reason.kind === "forbidden") return { status: reason.kind };
    if (reason.kind === "revision" || reason.kind === "publication") return { status: "stale" };
    removalGuardResult(reason, "delete");
    throw new Error("Unexpected replay for a Trash move.");
  }
  const queue = result.slots.queue?.[0] as
    | { event_id: string; pending_id: string | null; version: number }
    | undefined;
  return {
    status: "moved",
    revision: input.expectedRevision + 1,
    build:
      queue?.pending_id == null
        ? null
        : {
            coalesced: queue.event_id !== queue.pending_id,
            eventId: dispatcherEventId(queue.pending_id),
            targetVersion: queue.version,
          },
  };
}

export function removalGuardResult(
  miss: RemovalMiss,
  action: LinkImpactAction,
  idempotency?: { readonly fingerprint: string },
): ContentEntry | never {
  switch (miss.kind) {
    case "replay":
      if (idempotency === undefined || miss.requestHash !== idempotency.fingerprint)
        throw new DomainError(
          "CONTENT_INVALID_STATE",
          "Unpublication idempotency key was reused with different input.",
        );
      return JSON.parse(miss.responseJson) as ContentEntry;
    case "missing":
      if (action === "delete") throw new LaceError("NOT_FOUND", "Content entry does not exist.");
      throw new DomainError("CONTENT_INVALID_STATE", "Content entry does not exist.");
    case "forbidden":
      throw new DomainError("AUTHORIZATION_DENIED", "Content operation is not permitted.");
    case "singleton":
      throw new DomainError(
        "CONTENT_PAGE_SINGLETON",
        "Only collection entries can be moved to Trash.",
      );
    case "not_published":
      throw new DomainError("CONTENT_NOT_PUBLISHED", "The entry is not published.");
    case "publication":
      throw new DomainError(
        "CONTENT_REVISION_CONFLICT",
        action === "delete"
          ? "The publication state no longer matches the deletion guard."
          : "The published snapshot no longer matches the expected publication.",
      );
    case "impact":
      throw miss.error;
    case "revision":
      throw new DomainError(
        "CONTENT_REVISION_CONFLICT",
        "The draft revision no longer matches the deletion guard.",
      );
  }
}
