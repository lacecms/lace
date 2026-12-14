import type {
  ConfirmTrashGroup,
  CursorPageInput,
  TrashAdmissionOutcome,
  TrashGroupAccess,
  TrashGroupReadPort,
  TrashReviewOutcome,
  TrashReviewPort,
  TrashReviewScope,
} from "@lacecms/application";
import type { UnixMilliseconds } from "@lacecms/domain";
import type { TrashModelResolver } from "../content/trash-repository.js";
import type { ContentReadSql } from "../reads/content-reader.js";
import { operationalCursor } from "../shared/cursors.js";
import { assertPageSize } from "../shared/values.js";
import type { ExecuteWritePlan } from "../write-plan/plan.js";
import {
  trashActionAuthority,
  trashConfirmationDigest,
  validTrashRequestKey,
  visibleTrashGroup,
} from "./access.js";
import {
  orderTrashSelection,
  priorTrashGroupQuery,
  replayTrashGroup,
  reviewedPublicationSql,
  trashAdmissionPlan,
  validTrashConsent,
  type PriorTrashGroup,
  type SelectedTrashDependency,
} from "./admission.js";
import { reviewItemColumns, type ReviewItemRow } from "./evidence.js";
import { trashGroupPage, trashItemColumns } from "./results.js";
import {
  trashReviewPlan,
  trashReviewResult,
  validReviewScope,
  type TrashReviewRow,
} from "./review.js";
import { SqlTrashGroupWorker } from "./worker.js";

/** Reviews and durable explicit admission use the same guarded SQL on both adapters. */
export class SqlTrashGroups implements TrashReviewPort, TrashGroupReadPort {
  public readonly worker: SqlTrashGroupWorker;

  public constructor(
    private readonly sql: ContentReadSql,
    private readonly execute: ExecuteWritePlan,
    private readonly nextId: () => string,
    resolveModel: TrashModelResolver = () => undefined,
  ) {
    this.worker = new SqlTrashGroupWorker(sql, execute, resolveModel, nextId);
  }

  public async reviewTrash(
    access: TrashGroupAccess,
    scope: TrashReviewScope,
    timing: { readonly now: UnixMilliseconds; readonly expiresAt: UnixMilliseconds },
  ): Promise<TrashReviewOutcome> {
    if (!validReviewScope(scope)) return { status: "invalid" };
    const plan = trashReviewPlan(access, scope, this.nextId(), timing.now, timing.expiresAt);
    const result = await this.execute(plan, timing.now);
    return result.kind === "committed"
      ? { status: "reviewed", review: trashReviewResult(access, result) }
      : { status: result.reason };
  }

  public async admitTrashGroup(
    access: TrashGroupAccess,
    input: ConfirmTrashGroup,
    now: UnixMilliseconds,
  ): Promise<TrashAdmissionOutcome> {
    const digest = await trashConfirmationDigest(input);
    if (digest === null) return { status: "invalid" };
    const priorQuery = priorTrashGroupQuery(access, input.requestKey, now);
    const [[priorRows, reviewRows]] = await this.sql.readGroups(
      [
        priorQuery,
        {
          sql: `select r.*,${reviewedPublicationSql} as published
          from entry_trash_reviews r where r.id=? and r.actor_id=?`,
          params: [input.reviewId, access.actorId],
        },
      ],
      () => [],
    );
    const existing = priorRows?.[0] as PriorTrashGroup | undefined;
    if (existing) return replayTrashGroup(existing, digest);

    const review = reviewRows?.[0] as (TrashReviewRow & { published: number }) | undefined;
    if (!review) return { status: "expired" };
    const published = review.published === 1;
    const authority = trashActionAuthority(access, review.action, published);
    const [allowed] = await this.sql.all<{ allowed: number }>(
      `select (${authority.sql}) as allowed`,
      ...authority.params,
    );
    if (!allowed?.allowed) return { status: "forbidden" };
    if (review.expires_at <= now) return { status: "expired" };
    if (review.action === "empty" && review.total === 0) return { status: "invalid" };

    const items =
      review.action === "empty"
        ? []
        : await this.sql.all<ReviewItemRow>(
            `select ${reviewItemColumns} from entry_trash_review_items where review_id=? order by ordinal`,
            review.id,
          );
    if (review.action !== "empty" && items.length !== review.total) {
      // A completed group may have unpinned its review while this confirmation was loading it.
      const [prior] = await this.sql.all<PriorTrashGroup>(priorQuery.sql, ...priorQuery.params);
      return prior ? replayTrashGroup(prior, digest) : { status: "expired" };
    }
    if (!validTrashConsent(input, access, review, items)) return { status: "invalid" };
    const dependencies =
      review.action !== "move"
        ? []
        : await this.sql.all<SelectedTrashDependency>(
            `select s.source_entry_id as source,s.target_entry_id as target
        from entry_trash_review_sources s join entry_trash_review_items i
          on i.review_id=s.review_id and i.entry_id=s.source_entry_id
        where s.review_id=? and s.kind='typed-reference' and s.phase='published' and s.delivered_count>0`,
            review.id,
          );
    const order = orderTrashSelection(items, dependencies);
    if (order === null) return { status: "stale" };
    const groupId = this.nextId();
    const result = await this.execute(
      trashAdmissionPlan(access, review, order, input.requestKey, digest, groupId, now, published),
      now,
    );
    return result.kind === "committed" ? { status: "accepted", groupId } : result.reason;
  }

  public async findTrashGroupByKey(
    access: TrashGroupAccess,
    requestKey: string,
    now: UnixMilliseconds,
  ) {
    if (!validTrashRequestKey(requestKey)) return null;
    const visible = visibleTrashGroup(access, now);
    const [group] = await this.sql.all<{ groupId: string }>(
      `select id as groupId from entry_trash_groups where request_key=? and ${visible.sql}`,
      requestKey,
      ...visible.params,
    );
    return group ?? null;
  }

  public async readTrashGroup(
    access: TrashGroupAccess,
    groupId: string,
    page: CursorPageInput,
    now: UnixMilliseconds,
  ) {
    const limit = assertPageSize(page.limit);
    const kind = `trash-group:${groupId}`;
    const after = operationalCursor(page.after, kind, "cursor");
    const visible = visibleTrashGroup(access, now);
    const scope = `select id from entry_trash_groups where id=? and ${visible.sql}`;
    const params = [groupId, ...visible.params];
    const [[groups, counts, items]] = await this.sql.readGroups(
      [
        {
          sql: `select id,action,total,closed_at,receipt_json,sequence_cursor=sequence_ceiling as scan_complete
            from entry_trash_groups where id in (${scope})`,
          params,
        },
        {
          sql: `select state,count(*) as n from entry_trash_group_items where group_id in (${scope}) group by state`,
          params,
        },
        {
          sql: `select ${trashItemColumns} from entry_trash_group_items where group_id in (${scope})
        and ordinal>? order by ordinal limit ?`,
          params: [...params, after?.timestamp ?? -1, limit + 1],
        },
      ],
      () => [],
    );
    const group = groups?.[0] as Parameters<typeof trashGroupPage>[0] | undefined;
    return group
      ? trashGroupPage(
          group,
          counts as Parameters<typeof trashGroupPage>[1],
          items as Parameters<typeof trashGroupPage>[2],
          kind,
          limit,
        )
      : null;
  }
}
