import type {
  TrashGroupFailureReason,
  TrashGroupClosure,
  TrashGroupWorkerPort,
  TrashGroupLease,
  TrashGroupTransition,
  TrashGroupWork,
} from "@lacecms/application";
import {
  contentSnapshotId,
  unixMilliseconds,
  type ContentEntryId,
  type UnixMilliseconds,
} from "@lacecms/domain";
import type { TrashModelResolver } from "../content/trash-repository.js";
import type { ContentReadSql } from "../reads/content-reader.js";
import { assertPageSize } from "../shared/values.js";
import type { ExecuteWritePlan, WritePlanResult } from "../write-plan/plan.js";
import { closeTrashGroupPlan } from "./closure.js";
import { emptyTrashMemberPlan, emptyTrashWindowPlan } from "./empty.js";
import { prunedTrashCount, pruneTrashGroupResultsPlan, pruneTrashReviewsPlan } from "./history.js";
import {
  fencedTrashPlan,
  firstPendingTrashMember,
  trashGroupFence,
  trashGroupLeaseMs,
  trashMemberFence,
} from "./lease.js";
import { moveTrashMemberPlan } from "./move-member.js";
import {
  firstEmptyMember,
  memberReceipt,
  memberResult,
  trashGroupItem,
  trashMemberIdentity,
  type EmptyTrashItemRow,
  type TrashItemRow,
} from "./results.js";
import { retainedTrashMemberPlan } from "./retained-member.js";

function observedResult<Miss>(result: WritePlanResult<Miss>) {
  return result.kind === "committed"
    ? trashGroupItem(result.slots.member![0] as TrashItemRow)
    : null;
}

/** Leased group progress shared by SQLite and D1. */
export class SqlTrashGroupWorker implements TrashGroupWorkerPort {
  public constructor(
    private readonly sql: ContentReadSql,
    private readonly execute: ExecuteWritePlan,
    private readonly resolveModel: TrashModelResolver,
    private readonly nextId: () => string,
  ) {}

  public async dueTrashGroups(now: UnixMilliseconds, limit: number) {
    const rows = await this.sql.all<{ id: string }>(
      `select id from entry_trash_groups where closed_at is null and due_at<=?
        order by due_at,id limit ?`,
      now,
      assertPageSize(limit),
    );
    return rows.map(({ id }) => id);
  }

  public async claimTrashGroup(groupId: string, now: UnixMilliseconds) {
    const expiresAt = unixMilliseconds(now + trashGroupLeaseMs);
    const [lease] = await this.sql.all<TrashGroupLease>(
      `update entry_trash_groups set due_at=?,generation=generation+1 where id=? and closed_at is null and due_at<=?
        returning id as groupId,actor_id as actorId,action,generation,due_at as expiresAt`,
      expiresAt,
      groupId,
      now,
    );
    return lease ?? null;
  }

  public async nextTrashWake(groupId: string) {
    const [group] = await this.sql.all<{ dueAt: number }>(
      "select due_at as dueAt from entry_trash_groups where id=? and closed_at is null",
      groupId,
    );
    return group?.dueAt;
  }

  public async pruneTrashReviews(now: UnixMilliseconds, limit: number) {
    return prunedTrashCount(await this.execute(pruneTrashReviewsPlan(now, limit), now));
  }

  public async pruneTrashGroupResults(now: UnixMilliseconds, limit: number) {
    return prunedTrashCount(await this.execute(pruneTrashGroupResultsPlan(now, limit), now));
  }

  public async releaseTrashGroup(lease: TrashGroupLease, now: UnixMilliseconds) {
    const fence = trashGroupFence(lease, now);
    const rows = await this.sql.all<{ id: string }>(
      `update entry_trash_groups set due_at=?,generation=generation+1 where id=? and ${fence.sql} returning id`,
      now,
      lease.groupId,
      ...fence.params,
    );
    return rows.length === 1;
  }

  public async closeTrashGroup(
    lease: TrashGroupLease,
    event: Parameters<TrashGroupWorkerPort["closeTrashGroup"]>[1],
    now: UnixMilliseconds,
  ): Promise<TrashGroupClosure> {
    const result = await this.execute(closeTrashGroupPlan(lease, event, this.nextId(), now), now);
    if (result.kind === "rejected") return { status: "not-closed" };
    const { receipt_json } = result.slots.closure![0] as { receipt_json: string | null };
    return { status: "closed", build: receipt_json === null ? null : JSON.parse(receipt_json) };
  }

  public async nextTrashMember(
    lease: TrashGroupLease,
    now: UnixMilliseconds,
  ): Promise<TrashGroupWork | null> {
    if (lease.action === "empty") {
      const query = firstEmptyMember(lease, now);
      let [row] = await this.sql.all<EmptyTrashItemRow>(query.sql, ...query.params);
      if (!row) {
        const window = await this.execute(emptyTrashWindowPlan(lease, now), now);
        if (window.kind === "committed") row = window.slots.member![0] as EmptyTrashItemRow;
      }
      return row
        ? {
            action: "empty",
            member: { ...trashMemberIdentity(row), moveSequence: row.move_sequence },
          }
        : null;
    }
    const fence = trashGroupFence(lease, now);
    const [row] = await this.sql.all<
      TrashItemRow & { readonly published_snapshot_id: string | null }
    >(
      `select i.*,r.published_snapshot_id
        from entry_trash_group_items i join entry_trash_groups g on g.id=i.group_id
        join entry_trash_review_items r on r.review_id=g.review_id and r.entry_id=i.entry_id
        where i.group_id=? and i.entry_id=(${firstPendingTrashMember}) and ${fence.sql}`,
      lease.groupId,
      lease.groupId,
      ...fence.params,
    );
    if (!row) return null;
    const member = trashMemberIdentity(row);
    if (lease.action === "move")
      return {
        action: lease.action,
        member: {
          ...member,
          publishedSnapshotId:
            row.published_snapshot_id === null
              ? null
              : contentSnapshotId(row.published_snapshot_id),
        },
      };
    return { action: lease.action, member };
  }

  public async commitTrashMember(
    lease: TrashGroupLease,
    transition: TrashGroupTransition,
    now: UnixMilliseconds,
  ) {
    if (lease.action !== transition.action) return null;
    if (transition.action === "empty") {
      const result = await this.execute(emptyTrashMemberPlan(lease, transition, now), now);
      if (result.kind === "committed") return observedResult(result);
      const { entryId } = transition.member;
      if (result.reason === "denied")
        return this.failTrashMember(lease, entryId, "AUTHORIZATION_DENIED", now);
      // A sequence can only leave Trash once. Recheck the lease and pending item before recording it.
      if (result.reason === "absent") {
        const skipped = await this.execute(
          fencedTrashPlan(trashMemberFence(lease, entryId, now, transition.member), (guard) => [
            memberResult(lease, entryId, guard, "state='skipped'"),
            memberReceipt(lease.groupId, entryId),
          ]),
          now,
        );
        return observedResult(skipped);
      }
      return null;
    }
    const plan =
      transition.action === "move"
        ? moveTrashMemberPlan(lease, transition, now)
        : retainedTrashMemberPlan(
            lease,
            transition.member,
            transition.action,
            now,
            this.resolveModel,
          );
    const result = await this.execute(plan, now);
    if (result.kind === "committed") return observedResult(result);
    if (result.reason === null) return null;
    const entryId =
      transition.action === "move" ? transition.work.member.entryId : transition.member.entryId;
    return this.failTrashMember(lease, entryId, result.reason, now);
  }

  public async failTrashMember(
    lease: TrashGroupLease,
    entryId: ContentEntryId,
    reason: TrashGroupFailureReason,
    now: UnixMilliseconds,
  ) {
    const result = await this.execute(
      fencedTrashPlan(trashMemberFence(lease, entryId, now), (g) => [
        memberResult(lease, entryId, g, "state='failed', reason=?", [reason]),
        memberReceipt(lease.groupId, entryId),
      ]),
      now,
    );
    return observedResult(result);
  }

  public async retryTrashMember(
    lease: TrashGroupLease,
    entryId: ContentEntryId,
    now: UnixMilliseconds,
  ) {
    const result = await this.execute(
      fencedTrashPlan(trashMemberFence(lease, entryId, now), (g) => [
        memberResult(
          lease,
          entryId,
          g,
          `attempts=attempts+1,
          state=case when attempts>=2 then 'failed' else 'pending' end,
          reason=case when attempts>=2 then 'RETRY_EXHAUSTED' end`,
        ),
        {
          sql: `update entry_trash_groups set generation=generation+1,
            due_at=?+(select case when state='failed' then 0 else 1000*(1<<(attempts-1)) end
              from entry_trash_group_items where group_id=? and entry_id=?)
            where id=? and ${g.sql}`,
          params: [now, lease.groupId, entryId, lease.groupId, ...g.params],
          expectedChanges: 1,
        },
        memberReceipt(lease.groupId, entryId),
      ]),
      now,
    );
    return observedResult(result);
  }
}
