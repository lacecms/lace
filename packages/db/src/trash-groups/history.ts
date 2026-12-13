import { assertPageSize } from "../shared/values.js";
import type { WritePlanResult } from "../write-plan/plan.js";
import { trashGroupRetentionMs } from "./access.js";
import { fencedTrashPlan } from "./lease.js";

const expiredReviews = `select r.id from entry_trash_reviews r where r.expires_at<=?
  and not exists(select 1 from entry_trash_groups g where g.review_id=r.id)
  order by r.expires_at,r.id limit ?`;
const expiredGroups = `select id from entry_trash_groups where closed_at<=?
  order by closed_at,id limit ?`;

/** Unpinning at closure and eager expiry make partial pruning invisible to callers. */
export function pruneTrashReviewsPlan(now: number, limit: number) {
  const size = assertPageSize(limit);
  return fencedTrashPlan({ sql: "1", params: [] }, (guard) => [
    {
      sql: `delete from entry_trash_review_sources where rowid in (
        select rowid from entry_trash_review_sources where review_id in (${expiredReviews}) limit ?
      ) and ${guard.sql}`,
      params: [now, size, size, ...guard.params],
    },
    {
      sql: `delete from entry_trash_review_items where rowid in (
        select i.rowid from entry_trash_review_items i where i.review_id in (${expiredReviews})
        and not exists(select 1 from entry_trash_review_sources s
          where s.review_id=i.review_id and s.target_entry_id=i.entry_id) limit ?
      ) and ${guard.sql}`,
      params: [now, size, size, ...guard.params],
    },
    {
      slot: "deleted",
      sql: `delete from entry_trash_reviews where id in (${expiredReviews})
        and not exists(select 1 from entry_trash_review_items i where i.review_id=entry_trash_reviews.id)
        and ${guard.sql} returning id`,
      params: [now, size, ...guard.params],
    },
  ]);
}

/** Whole-site emptying can produce arbitrarily many items, so avoid an unbounded cascade. */
export function pruneTrashGroupResultsPlan(now: number, limit: number) {
  const cutoff = now - trashGroupRetentionMs;
  const size = assertPageSize(limit);
  return fencedTrashPlan({ sql: "1", params: [] }, (guard) => [
    {
      sql: `delete from entry_trash_group_items where rowid in (
        select rowid from entry_trash_group_items where group_id in (${expiredGroups}) limit ?
      ) and ${guard.sql}`,
      params: [cutoff, size, size, ...guard.params],
    },
    {
      slot: "deleted",
      sql: `delete from entry_trash_groups where id in (${expiredGroups})
        and not exists(select 1 from entry_trash_group_items i where i.group_id=entry_trash_groups.id)
        and ${guard.sql} returning id`,
      params: [cutoff, size, ...guard.params],
    },
  ]);
}

export function prunedTrashCount<Miss>(result: WritePlanResult<Miss>) {
  return result.kind === "committed" ? result.slots.deleted!.length : 0;
}
