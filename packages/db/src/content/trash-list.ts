import { actorDisplayName, validateListQueryBudget } from "@lacecms/application";
import type { TrashListItem, TrashListPage, TrashListQuery } from "@lacecms/application";
import { literalLikePattern, sha256CanonicalJson, type ListQueryLimits } from "@lacecms/content";
import { actorId, contentEntryId, contentModelKey, unixMilliseconds } from "@lacecms/domain";
import { encodeCursor, operationalCursor, operationalPage } from "../shared/cursors.js";
import { retainedEntrySql } from "../shared/entry-membership.js";
import { assertPageSize } from "../shared/values.js";

export interface TrashListRow {
  readonly id: string;
  readonly model_key: string;
  readonly label: string;
  readonly title: string;
  readonly revision: number;
  readonly deleted_at: number;
  readonly deleted_by: string;
  readonly deleted_by_name: string | null;
  readonly purge_at: number | null;
}

function trashItem(row: TrashListRow): TrashListItem {
  return {
    entryId: contentEntryId(row.id),
    modelKey: contentModelKey(row.model_key),
    modelLabel: row.label,
    title: row.title,
    revision: row.revision,
    deletedBy: {
      id: actorId(row.deleted_by),
      displayName: actorDisplayName(row.deleted_by, row.deleted_by_name),
    },
    deletedAt: unixMilliseconds(row.deleted_at),
    purgeAt: row.purge_at === null ? null : unixMilliseconds(row.purge_at),
  };
}

export async function trashListPlan(query: TrashListQuery, limits: ListQueryLimits) {
  const { modelKey } = query;
  const q = query.q?.trim() || undefined;
  const limit = assertPageSize(query.limit);
  validateListQueryBudget(q, [], limits);
  const kind = `trash:${await sha256CanonicalJson([modelKey ?? null, q ?? null])}`;
  const cursor = operationalCursor(query.after, kind, "cursor");
  const clauses = [retainedEntrySql("e")];
  const params: (number | string)[] = [];
  if (modelKey !== undefined) {
    clauses.push("e.model_key = ?");
    params.push(modelKey);
  }
  if (q !== undefined) {
    clauses.push("d.title like ? escape '\\'");
    params.push(literalLikePattern(q));
  }
  if (cursor !== undefined) {
    clauses.push("(e.deleted_at, e.id) < (?, ?)");
    params.push(cursor.timestamp, cursor.id);
  }

  return {
    items: {
      sql: `select e.id, e.model_key, m.label, d.title, d.revision,
        e.deleted_at, e.deleted_by, profile.display_name as deleted_by_name, e.purge_at
        from content_entries e
        join content_models m on m.key = e.model_key
        join content_snapshots d on d.id = e.draft_snapshot_id
        left join content_actor_profiles profile on profile.actor_id = e.deleted_by
        where ${clauses.join(" and ")}
        order by e.deleted_at desc, e.id desc limit ?`,
      params: [...params, limit + 1],
    },
    total: {
      sql: `select count(*) as total from content_entries where ${retainedEntrySql()}`,
      params: [],
    },
    page(rows: readonly TrashListRow[], total: number): TrashListPage {
      return {
        ...operationalPage(
          rows,
          limit,
          (row) => encodeCursor(kind, row.deleted_at, row.id),
          trashItem,
        ),
        total,
      };
    },
  };
}
