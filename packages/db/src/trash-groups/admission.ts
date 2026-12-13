import type {
  ConfirmTrashGroup,
  TrashAdmissionOutcome,
  TrashGroupAccess,
} from "@lacecms/application";
import type { WritePlan } from "../write-plan/plan.js";
import {
  liveTrashGroup,
  publicationFingerprintPrefix,
  trashActionAuthority,
  visibleTrashGroup,
} from "./access.js";
import { moveReviewRow, type ReviewItemRow } from "./evidence.js";
import { currentReviewedSelectionSql, type TrashReviewRow } from "./review.js";

type RejectedAdmission =
  | Exclude<TrashAdmissionOutcome, { status: "accepted" | "replayed" }>
  | { readonly status: "replayed"; readonly groupId: string };

export const reviewedPublicationSql =
  "exists(select 1 from entry_trash_review_items i where i.review_id=r.id and i.published_snapshot_id is not null)";

export type PriorTrashGroup = {
  readonly id: string;
  readonly fingerprint: string;
  readonly visible: number;
};

export function priorTrashGroupQuery(access: TrashGroupAccess, requestKey: string, now: number) {
  const visible = visibleTrashGroup(access, now);
  const live = liveTrashGroup(now);
  return {
    sql: `select id,fingerprint,(${visible.sql}) as visible
      from entry_trash_groups where actor_id=? and request_key=? and ${live.sql}`,
    params: [...visible.params, access.actorId, requestKey, ...live.params],
  };
}

export function replayTrashGroup(prior: PriorTrashGroup, digest: string): RejectedAdmission {
  if (!prior.visible) return { status: "forbidden" };
  const expected = prior.fingerprint.startsWith(publicationFingerprintPrefix)
    ? publicationFingerprintPrefix + digest
    : digest;
  return prior.fingerprint === expected
    ? { status: "replayed", groupId: prior.id }
    : { status: "key-conflict" };
}

export function validTrashConsent(
  input: ConfirmTrashGroup,
  access: TrashGroupAccess,
  review: TrashReviewRow,
  items: readonly ReviewItemRow[],
): boolean {
  const acknowledgments = input.acknowledgments ?? [];
  if (review.action !== "move")
    return (
      acknowledgments.length === 0 &&
      (review.action === "restore"
        ? input.confirmation === undefined
        : input.confirmation === "DELETE")
    );
  if (input.confirmation !== undefined) return false;

  const consent = new Map(acknowledgments.map((ack) => [ack.entryId, ack]));
  for (const item of items) {
    const row = moveReviewRow(item, access.actorId, review.graph_revision!);
    const ack = consent.get(row.entryId);
    if (
      ack?.draftReferences?.receipt !== row.typedReferences.receipt ||
      ack?.publishedLinks?.receipt !==
        (row.urlLinks.publishedVisibleCount > 0 ? row.urlLinks.receipt : undefined)
    )
      return false;
    consent.delete(row.entryId);
  }
  return consent.size === 0;
}

export interface SelectedTrashDependency {
  readonly source: string;
  readonly target: string;
}

/** Delivered typed referrers must run before their targets. Keep input order among ready rows. */
export function orderTrashSelection(
  items: readonly ReviewItemRow[],
  dependencies: readonly SelectedTrashDependency[],
): readonly string[] | null {
  const blockers = new Map(items.map(({ entry_id }) => [entry_id, 0]));
  const targets = new Map<string, string[]>();
  for (const { source, target } of dependencies) {
    blockers.set(target, blockers.get(target)! + 1);
    const outgoing = targets.get(source) ?? [];
    outgoing.push(target);
    targets.set(source, outgoing);
  }
  const ordered: string[] = [];
  while (blockers.size) {
    const ready = [...blockers].find(([, count]) => count === 0)?.[0];
    if (ready === undefined) return null;
    ordered.push(ready);
    blockers.delete(ready);
    for (const target of targets.get(ready) ?? []) blockers.set(target, blockers.get(target)! - 1);
  }
  return ordered;
}

export function trashAdmissionPlan(
  access: TrashGroupAccess,
  review: TrashReviewRow,
  order: readonly string[],
  requestKey: string,
  digest: string,
  groupId: string,
  now: number,
  published: boolean,
): WritePlan<RejectedAdmission> {
  const authority = trashActionAuthority(access, review.action, published);
  const live = liveTrashGroup(now);
  const prior = priorTrashGroupQuery(access, requestKey, now);
  const scope = currentReviewedSelectionSql(review);
  const matchesReview = `id=? and actor_id=? and action=? and expires_at>? and
    not exists(select 1 from entry_trash_groups where review_id=?)`;
  return {
    admission: {
      sql: `(${authority.sql}) and not exists(select 1 from entry_trash_groups
        where actor_id=? and request_key=? and ${live.sql})
        and exists(select 1 from entry_trash_reviews where ${matchesReview}) and (${scope.sql})`,
      params: [
        ...authority.params,
        access.actorId,
        requestKey,
        ...live.params,
        review.id,
        access.actorId,
        review.action,
        now,
        review.id,
        ...scope.params,
      ],
    },
    diagnostics: {
      prior,
      state: {
        sql: `select (${authority.sql}) as allowed,
          exists(select 1 from entry_trash_reviews where id=? and actor_id=? and expires_at>?) as live`,
        params: [...authority.params, review.id, access.actorId, now],
      },
    },
    diagnose: (rows) => {
      const existing = rows.prior?.[0] as PriorTrashGroup | undefined;
      if (existing) return replayTrashGroup(existing, digest);
      const state = rows.state![0] as { allowed: number; live: number };
      if (!state.allowed) return { status: "forbidden" };
      return { status: state.live ? "stale" : "expired" };
    },
    statements: (g) => [
      {
        // Free the expired key without cascading through a large result on the admission path.
        // The leading space is outside the public key alphabet.
        sql: `update entry_trash_groups set request_key=' '||id
          where actor_id=? and request_key=? and closed_at<=? and ${g.sql}`,
        params: [access.actorId, requestKey, ...live.params, ...g.params],
      },
      {
        checkpoint: "trash-group.admission",
        sql: `insert into entry_trash_groups
          (id,actor_id,review_id,action,request_key,fingerprint,total,graph_revision,sequence_ceiling,created_at,due_at)
          select ?,actor_id,id,action,?,?,total,graph_revision,membership_version,?,?
          from entry_trash_reviews where id=? and ${g.sql}`,
        params: [
          groupId,
          requestKey,
          published ? publicationFingerprintPrefix + digest : digest,
          now,
          now,
          review.id,
          ...g.params,
        ],
        expectedChanges: 1,
      },
      ...(review.action === "empty"
        ? []
        : [
            {
              checkpoint: "trash-group.items",
              sql: `insert into entry_trash_group_items (group_id,entry_id,ordinal,model_key,title,revision)
          select ?,i.entry_id,cast(j.key as integer),i.model_key,i.title,i.revision
          from json_each(?) j join entry_trash_review_items i on i.entry_id=j.value and i.review_id=?
          where ${g.sql}`,
              params: [groupId, JSON.stringify(order), review.id, ...g.params],
              expectedChanges: order.length,
            },
          ]),
    ],
  };
}
