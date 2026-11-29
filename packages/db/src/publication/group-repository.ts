import { assertPageSize } from "../shared/values.js";
import { closePublicationGroupPlan } from "./group-closure.js";
import { preparePublicationGroupAdmission } from "@lacecms/application";
import { DomainError } from "@lacecms/domain";
import { publicationGuardResult } from "./write-plan.js";
import {
  RUNNABLE_ITEM,
  memberStatus,
  pendingMember,
  publishMemberPlan,
  settleMemberPlan,
} from "./group-member.js";

import type {
  OutboxEventRequest,
  PreparedPublication,
  PublicationSelection,
  PublicationDiagnostic,
  PublicationMemberState,
  AdmitPublicationGroup,
  PublicationAdmission,
  PublicationGroupPort,
  PublicationGroupPage,
  PublicationGroupItem,
  PublicationGroupLease,
} from "@lacecms/application";
import type { ContentReadSql } from "../reads/content-reader.js";
import type {
  WritePlan,
  WritePlanResult,
  WritePlanSql,
  WritePlanGuard,
  WritePlanStatement,
} from "../write-plan/plan.js";
import { ACTIVE_ADMIN, GROUP_RETENTION_MS, groupAdmission, groupFence } from "./group-admission.js";

type ExecuteGroupPlan = <Miss>(
  plan: WritePlan<Miss>,
  now: number,
) => Promise<WritePlanResult<Miss>>;

function guardedGroupPlan(
  admission: WritePlanSql,
  statements: (guard: WritePlanGuard) => readonly WritePlanStatement[],
): WritePlan<null> {
  return { admission, diagnostics: {}, diagnose: () => null, statements };
}

function expiredGroups(now: number, guard: WritePlanGuard): WritePlanStatement {
  return {
    sql: `delete from publication_groups where id in (select id from publication_groups where closed_at<=? order by closed_at limit 20) and ${guard.sql}`,
    params: [now - GROUP_RETENTION_MS, ...guard.params],
  };
}

/** Shared group state machine over a SQLite transaction or a guarded D1 batch. */
export class SqlPublicationGroups implements PublicationGroupPort {
  public constructor(
    private readonly sql: ContentReadSql,
    private readonly execute: ExecuteGroupPlan,
    private readonly nextId: () => string,
  ) {}

  public async close(lease: PublicationGroupLease, event: OutboxEventRequest, now: number) {
    const result = await this.execute(
      closePublicationGroupPlan(lease, event, this.nextId(), now),
      now,
    );
    return result.kind === "committed";
  }

  /** Operational counters for a committed closure, including when the submitting user is gone. */
  public async completionSummary(groupId: string) {
    const [summary] = await this.sql.all<{
      published: number;
      current: number;
      failed: number;
      retries: number;
      eventId: string | null;
      targetVersion: number | null;
    }>(
      `select sum(i.state='published') as published, sum(i.state='current') as current,
        sum(i.state='failed') as failed, sum(i.attempts) as retries,
        g.receipt_json->>'eventId' as eventId, g.receipt_json->>'targetVersion' as targetVersion
        from publication_groups g join publication_group_items i on i.group_id=g.id
        where g.id=? and g.closed_at is not null group by g.id`,
      groupId,
    );
    return summary;
  }

  public async publish(lease: PublicationGroupLease, prepared: PreparedPublication, now: number) {
    const result = await this.execute(publishMemberPlan(lease, prepared, now), now);
    if (result.kind === "committed") return true;
    if (result.reason.kind === "member") return false;
    if (result.reason.kind === "configuration")
      throw new DomainError("CONTENT_REVISION_CONFLICT", "The content model changed.");
    publicationGuardResult(prepared.command, prepared.entry, result.reason);
    throw new Error("Unexpected keyed replay for group member.");
  }

  public async next(lease: PublicationGroupLease, now: number) {
    const fence = groupFence(lease, now);
    const rows = await this.sql.all<PublicationSelection>(
      `select i.entry_id as entryId,i.revision from publication_group_items i where i.group_id=? and i.state='pending' and ${fence.sql} order by (${RUNNABLE_ITEM}) desc,i.ordinal limit 1`,
      lease.groupId,
      ...fence.params,
    );
    return rows[0] ?? null;
  }

  public async retry(lease: PublicationGroupLease, member: PublicationSelection, now: number) {
    const key = [lease.groupId, member.entryId];
    const result = await this.execute(
      guardedGroupPlan(pendingMember(lease, member, now), (g) => [
        {
          sql: `update publication_group_items set attempts=attempts+1,
        state=case when attempts>=2 then 'failed' else 'pending' end,
        reason=case when attempts>=2 then 'STORAGE_RETRY_EXHAUSTED' end,blocker=null,field_path=null
        where group_id=? and entry_id=? and ${g.sql}`,
          params: [...key, ...g.params],
          expectedChanges: 1,
        },
        {
          sql: `update publication_groups set generation=generation+1,due_at=?+(select case when state='failed' then 0 else 1000*(1<<(attempts-1)) end from publication_group_items where group_id=? and entry_id=?) where id=? and ${g.sql}`,
          params: [now, ...key, lease.groupId, ...g.params],
        },
        {
          slot: "member",
          sql: "select state from publication_group_items where group_id=? and entry_id=?",
          params: key,
        },
      ]),
      now,
    );
    return result.kind === "rejected"
      ? null
      : (result.slots.member![0] as { state: PublicationMemberState }).state;
  }

  public async settle(
    lease: PublicationGroupLease,
    member: PublicationSelection,
    now: number,
    diagnostic?: PublicationDiagnostic,
  ) {
    if (!diagnostic) {
      // Most deliveries only need a read here. Both the publication and the terminal
      // classification below recheck membership, authority and revision at commit.
      const fence = groupFence(lease, now);
      const status = memberStatus(lease, member);
      const [row] = await this.sql.all<{ state: PublicationMemberState; code: string | null }>(
        `select state, (${status.sql}) as code from publication_group_items
         where group_id=? and entry_id=? and revision=? and ${fence.sql}`,
        ...status.params,
        lease.groupId,
        member.entryId,
        member.revision,
        ...fence.params,
      );
      if (!row || row.state !== "pending" || row.code === null) return row?.state ?? null;
    }
    const result = await this.execute(settleMemberPlan(lease, member, now, diagnostic), now);
    return result.kind === "rejected"
      ? result.reason
      : (result.slots.member![0] as { state: PublicationMemberState }).state;
  }

  public async admit(
    input: AdmitPublicationGroup,
    now: number,
    onCreated?: (id: string) => Promise<void>,
  ): Promise<PublicationAdmission> {
    const admission = await preparePublicationGroupAdmission(input);
    if (!admission) return { kind: "invalid" };
    const { reviewed, digest } = admission;
    const id = this.nextId();
    const result = await this.execute(groupAdmission(reviewed, id, digest, now), now);
    if (result.kind === "rejected") return result.reason;
    await onCreated?.(id);
    return { kind: "accepted", groupId: id };
  }

  public async nextWake(groupId: string) {
    const [open] = await this.sql.all<{ dueAt: number }>(
      "select due_at as dueAt from publication_groups where id=? and closed_at is null",
      groupId,
    );
    return open?.dueAt;
  }

  /** Move overdue notifications to the back of the due index while keeping them claimable.
   * The grace window throttles concurrent cron runs and gives normal Queue delivery priority. */
  public async recoverNotifications(now: number, limit: number) {
    const result = await this.execute(
      guardedGroupPlan({ sql: "1", params: [] }, (g) => [
        {
          slot: "due",
          sql: `update publication_groups set due_at=?, generation=generation+1
            where id in (select id from publication_groups where closed_at is null and due_at<=?
              order by due_at,id limit ?) and ${g.sql} returning id`,
          params: [now, now - 60_000, assertPageSize(limit), ...g.params],
        },
        expiredGroups(now, g),
      ]),
      now,
    );
    return result.kind === "committed"
      ? (result.slots.due as { id: string }[]).map((row) => row.id)
      : [];
  }

  public async due(now: number, limit: number) {
    const rows = await this.sql.all<{ id: string }>(
      "select id from publication_groups where closed_at is null and due_at<=? order by due_at,id limit ?",
      now,
      assertPageSize(limit),
    );
    return rows.map((r) => r.id);
  }

  public async claim(groupId: string, now: number) {
    // A single guarded UPDATE is already atomic on SQLite and D1. RETURNING
    // obtains this claimant's generation without a second read or a batch guard.
    const [lease] = await this.sql.all<PublicationGroupLease>(
      `update publication_groups set due_at=?,generation=generation+1
       where id=? and closed_at is null and due_at<=?
       returning id as groupId,generation,actor_id as actorId,model_key as modelKey`,
      now + 60_000,
      groupId,
      now,
    );
    return lease ?? null;
  }

  public async release(lease: PublicationGroupLease, now: number) {
    const fence = groupFence(lease, now);
    const rows = await this.sql.all<{ id: string }>(
      `update publication_groups set generation=generation+1,due_at=?
       where id=? and ${fence.sql} returning id`,
      now,
      lease.groupId,
      ...fence.params,
    );
    return rows.length === 1;
  }

  public async page(
    groupId: string,
    actorId: string,
    modelKey: string,
    afterOrdinal: number,
    limit: number,
    now: number,
  ): Promise<PublicationGroupPage | null> {
    const visible = `select id from publication_groups where id=? and actor_id=? and model_key=? and (closed_at is null or closed_at>?) and ${ACTIVE_ADMIN}`;
    const params = [groupId, actorId, modelKey, now - GROUP_RETENTION_MS, actorId];
    const [[groups, counts, items]] = await this.sql.readGroups(
      [
        {
          sql: `select closed_at,receipt_json from publication_groups where id in (${visible})`,
          params,
        },
        {
          sql: `select state,count(*) as n from publication_group_items where group_id in (${visible}) group by state`,
          params,
        },
        {
          sql: `select entry_id as entryId,revision,ordinal,label,state,reason,field_path as fieldPath,blocker from publication_group_items where group_id in (${visible}) and ordinal>? order by ordinal limit ?`,
          params: [...params, afterOrdinal, assertPageSize(limit)],
        },
      ],
      () => [],
    );
    const group = groups?.[0] as
      | { closed_at: number | null; receipt_json: string | null }
      | undefined;
    if (!group) return null;
    const totals = { pending: 0, published: 0, current: 0, failed: 0 };
    for (const row of counts as { state: keyof typeof totals; n: number }[])
      totals[row.state] = row.n;
    return {
      closedAt: group.closed_at,
      receipt: group.receipt_json === null ? null : JSON.parse(group.receipt_json),
      counts: totals,
      items: items as PublicationGroupItem[],
    };
  }

  public async purge(now: number) {
    const result = await this.execute(
      guardedGroupPlan({ sql: "1", params: [] }, (g) => [
        expiredGroups(now, g),
        { slot: "purged", sql: "select changes() as n", params: [] },
      ]),
      now,
    );
    return result.kind === "committed" ? (result.slots.purged![0] as { n: number }).n : 0;
  }
}
