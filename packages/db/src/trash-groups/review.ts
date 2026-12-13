import type {
  TrashGroupAccess,
  TrashReview,
  TrashReviewOutcome,
  TrashReviewScope,
} from "@lacecms/application";
import { contentModelKey, unixMilliseconds } from "@lacecms/domain";
import { activeEntrySql, retainedEntrySql } from "../shared/entry-membership.js";
import type { WritePlan, WritePlanResult, WritePlanStatement } from "../write-plan/plan.js";
import { maxTrashSelection, trashActionAuthority, validTrashIdentity } from "./access.js";
import {
  graphRevisionSql,
  moveReviewRow,
  moveSourcesSql,
  reviewedEntry,
  reviewItemColumns,
} from "./evidence.js";
import type { ReviewItemRow } from "./evidence.js";

export interface TrashReviewRow {
  readonly id: string;
  readonly action: TrashReviewScope["action"];
  readonly model_key: string | null;
  readonly graph_revision: number | null;
  readonly membership_version: number | null;
  readonly expires_at: number;
  readonly total: number;
}

export type ReviewFailure = Exclude<TrashReviewOutcome, { status: "reviewed" }>["status"];

export function validReviewScope(scope: TrashReviewScope): boolean {
  if (scope.action === "empty") return Object.keys(scope).length === 1;
  if (scope.action !== "move" && scope.action !== "restore" && scope.action !== "purge")
    return false;
  if (
    (scope.action === "move"
      ? !validTrashIdentity(scope.modelKey)
      : Object.hasOwn(scope, "modelKey")) ||
    !Array.isArray(scope.selection) ||
    scope.selection.length < 1 ||
    scope.selection.length > maxTrashSelection
  )
    return false;
  const ids = new Set<string>();
  for (const item of scope.selection) {
    if (
      !item ||
      !validTrashIdentity(item.entryId) ||
      ids.has(item.entryId) ||
      !Number.isSafeInteger(item.expectedRevision) ||
      item.expectedRevision < 1
    )
      return false;
    ids.add(item.entryId);
  }
  return true;
}

const selectionSql = `select cast(key as integer) as ordinal,
  value->>'entryId' as entry_id,value->>'expectedRevision' as revision from json_each(?)`;

export function trashReviewPlan(
  access: TrashGroupAccess,
  scope: TrashReviewScope,
  id: string,
  now: number,
  expiresAt: number,
): WritePlan<ReviewFailure> {
  const move = scope.action === "move";
  const empty = scope.action === "empty";
  const authority = trashActionAuthority(access, scope.action);
  const publish = trashActionAuthority(access, "move", true);
  const selected = empty
    ? []
    : scope.selection.map(({ entryId, expectedRevision }) => ({
        entryId,
        expectedRevision,
      }));
  const selection = JSON.stringify(selected);
  const cte = `with selection as (${selectionSql}), selected as materialized (
    select selection.*,e.model_key,e.singleton_key,e.deleted_at,m.kind,d.title,d.revision as current_revision,e.published_snapshot_id
    from selection left join content_entries e on e.id=selection.entry_id
    left join content_snapshots d on d.id=e.draft_snapshot_id
    left join content_models m on m.key=e.model_key
  )`;
  const admissionOutcome = {
    sql: `${cte} select case
      when not (${authority.sql}) then 2
      ${
        empty
          ? ""
          : `when exists(select 1 from selected where current_revision is null or deleted_at is ${move ? "not " : ""}null) then 4
      when exists(select 1 from selected where kind<>'collection' or singleton_key is not null) then 3
      ${
        move
          ? `when exists(select 1 from selected where model_key<>?) then 3
      when exists(select 1 from selected where published_snapshot_id is not null) and not (${publish.sql}) then 2`
          : ""
      }
      when exists(select 1 from selected where revision<>current_revision) then 4`
      }
      else 1 end`,
    params: [selection, ...authority.params, ...(move ? [scope.modelKey, ...publish.params] : [])],
  };
  return {
    admission: { sql: `(${admissionOutcome.sql})=1`, params: admissionOutcome.params },
    admissionOutcome,
    diagnoseOutcome: (result) => (result === 2 ? "forbidden" : result === 3 ? "invalid" : "stale"),
    diagnostics: {},
    diagnose() {
      throw new Error("Missing atomic Trash review outcome.");
    },
    statements: (g) => {
      const statements: WritePlanStatement[] = [
        {
          sql: `insert into entry_trash_reviews
          (id,actor_id,action,model_key,total,graph_revision,membership_version,created_at,expires_at)
          select ?,?,?,?,${empty ? `(select count(*) from content_entries where ${retainedEntrySql()})` : "?"},
          ${move ? graphRevisionSql : "null"},
          ${empty ? "(select version from entry_trash_state where singleton_key=1)" : "null"},?,?
          where ${g.sql}`,
          params: [
            id,
            access.actorId,
            scope.action,
            move ? scope.modelKey : null,
            ...(empty ? [] : [selected.length]),
            now,
            expiresAt,
            ...g.params,
          ],
          expectedChanges: 1,
        },
      ];
      if (!empty)
        statements.push({
          sql: `${cte} insert into entry_trash_review_items
          (review_id,entry_id,ordinal,model_key,title,revision,published_snapshot_id)
          select ?,entry_id,ordinal,model_key,title,revision,published_snapshot_id from selected where ${g.sql}`,
          params: [selection, id, ...g.params],
          expectedChanges: selected.length,
        });
      if (move)
        statements.push(
          {
            sql: `insert into entry_trash_review_sources
            (review_id,target_entry_id,source_entry_id,snapshot_id,kind,phase,locations_hash,usage_count,delivered_count)
            select ?,sources.* from (${moveSourcesSql("select entry_id from entry_trash_review_items where review_id=?")}) sources
            where ${g.sql}`,
            params: [id, id, ...g.params],
          },
          {
            sql: `update entry_trash_review_items as i set impact_json=(
            select json_object(
              'draftReferences',coalesce(sum(case when kind='typed-reference' and phase='draft' then usage_count end),0),
              'publishedBlockers',coalesce(sum(case when kind='typed-reference' and phase='published' then delivered_count end),0),
              'draftLinks',coalesce(sum(case when kind='url-link' and phase='draft' then usage_count end),0),
              'publishedVisible',coalesce(sum(case when kind='url-link' and phase='published' then delivered_count end),0),
              'publishedHidden',coalesce(sum(case when kind='url-link' and phase='published' then usage_count-delivered_count end),0))
            from entry_trash_review_sources s where s.review_id=i.review_id and s.target_entry_id=i.entry_id)
            where review_id=? and ${g.sql}`,
            params: [id, ...g.params],
            expectedChanges: selected.length,
          },
        );
      return [
        ...statements,
        { slot: "review", sql: "select * from entry_trash_reviews where id=?", params: [id] },
        {
          slot: "rows",
          sql: `select ${reviewItemColumns} from entry_trash_review_items where review_id=? order by ordinal`,
          params: [id],
        },
      ];
    },
  };
}

export function trashReviewResult(
  access: TrashGroupAccess,
  result: Extract<WritePlanResult<ReviewFailure>, { kind: "committed" }>,
): TrashReview {
  const review = result.slots.review![0] as TrashReviewRow;
  const rows = result.slots.rows as readonly ReviewItemRow[];
  const identity = { reviewId: review.id, expiresAt: unixMilliseconds(review.expires_at) };
  switch (review.action) {
    case "empty":
      return {
        ...identity,
        action: review.action,
        membership: {
          count: review.total,
          membershipVersion: review.membership_version!,
          sequenceCeiling: review.membership_version!,
        },
      };
    case "move": {
      const graphRevision = review.graph_revision!;
      const entries = rows.map((row) => moveReviewRow(row, access.actorId, graphRevision));
      const publishedCount = entries.filter(
        ({ publishedSnapshotId }) => publishedSnapshotId !== null,
      ).length;
      return {
        ...identity,
        action: review.action,
        modelKey: contentModelKey(review.model_key!),
        rows: entries,
        publishedCount,
        draftCount: entries.length - publishedCount,
        graphRevision,
      };
    }
    default:
      return { ...identity, action: review.action, rows: rows.map(reviewedEntry) };
  }
}

/** Confirmation fences all identities and the move impact shown by the review. */
export function currentReviewedSelectionSql(review: TrashReviewRow) {
  if (review.action === "empty")
    return {
      sql: "(select version from entry_trash_state where singleton_key=1)=?",
      params: [review.membership_version],
    };
  const move = review.action === "move";
  return {
    sql: `not exists(select 1 from entry_trash_review_items i
      left join content_entries e on e.id=i.entry_id
      left join content_snapshots d on d.id=e.draft_snapshot_id
      where i.review_id=? and (d.id is null or d.revision<>i.revision or d.title<>i.title or e.model_key<>i.model_key
        or (not (${move ? activeEntrySql("e") : retainedEntrySql("e")}))
        or e.published_snapshot_id is not i.published_snapshot_id))
      ${move ? `and ${graphRevisionSql}=?` : ""}`,
    params: [review.id, ...(move ? [review.graph_revision] : [])],
  };
}
