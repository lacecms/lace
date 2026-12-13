import { internalLinkIssuePath } from "@lacecms/application";
import type {
  DueTrashEntry,
  PurgeDueTrashEntryCommand,
  PurgeTrashEntryCommand,
  PurgeTrashEntryOutcome,
  RestoreTrashEntryCommand,
  RestoreTrashEntryOutcome,
  TrashExpiryPort,
} from "@lacecms/application";
import { encodeFieldPath } from "@lacecms/content";
import { contentEntryId, unixMilliseconds } from "@lacecms/domain";
import type { UnixMilliseconds } from "@lacecms/domain";
import { retainedEntrySql } from "../shared/entry-membership.js";
import { assertPageSize } from "../shared/values.js";
import type { WritePlan, WritePlanResult } from "../write-plan/plan.js";
import type { BlockRow } from "./blocks.js";
import type { ContentModelResolver } from "./entries.js";
import { snapshotValue, storedSnapshots, type SnapshotRow } from "./snapshots.js";
import {
  purgeDueTrashWritePlan,
  purgeTrashWritePlan,
  restoreTrashWritePlan,
  trashRestoreModelQuery,
} from "./trash-write-plan.js";
import type { TrashModelBaseline } from "./trash-write-plan.js";

interface TrashReadSql {
  all<Row>(sql: string, ...params: unknown[]): Promise<readonly Row[]>;
}

type ExecuteTrashPlan = <Miss>(
  plan: WritePlan<Miss>,
  now: number,
) => Promise<WritePlanResult<Miss>>;
export type TrashModelResolver = (key: string) => TrashModelBaseline | undefined;

interface UnavailableReferenceRow {
  readonly source_key: string;
  readonly area: "fields" | "data";
  readonly field_path: string;
  readonly target_entry_id: string;
}

/** Restore and purge share the same admission and committed receipts on both databases. */
export class SqlEntryTrash implements TrashExpiryPort {
  public constructor(
    private readonly sql: TrashReadSql,
    private readonly execute: ExecuteTrashPlan,
    private readonly resolveModel: ContentModelResolver,
    private readonly resolveBaseline: TrashModelResolver | undefined,
  ) {}

  public async restoreTrashEntry(
    input: RestoreTrashEntryCommand,
  ): Promise<RestoreTrashEntryOutcome> {
    const query = trashRestoreModelQuery(input);
    const [retained] = await this.sql.all<{ model_key: string }>(query.sql, ...query.params);
    const model = retained && this.resolveModel(retained.model_key);
    const baseline = model?.kind === "collection" ? this.resolveBaseline?.(model.key) : undefined;
    const result = await this.execute(
      restoreTrashWritePlan(input, baseline && model ? { key: model.key, baseline } : undefined),
      input.restoredAt,
    );
    if (result.kind === "rejected") return { status: result.reason };

    const snapshots = result.slots.draft as readonly SnapshotRow[];
    const blocks = result.slots.blocks as readonly BlockRow[];
    const draft = snapshotValue(storedSnapshots(snapshots, blocks).get(snapshots[0]!.id)!, "draft");
    const blockKeys = blocks.map((block) => block.block_key);
    const references = result.slots.warnings as readonly UnavailableReferenceRow[];
    return {
      status: "restored",
      entry: Object.freeze({ id: input.entryId, model: Object.freeze({ ...model! }), draft }),
      warnings: references.map((row) => ({
        path: encodeFieldPath(
          internalLinkIssuePath(
            {
              sourceKey: row.source_key,
              area: row.area,
              pointer: row.field_path,
            },
            blockKeys,
          ),
        ),
        targetId: contentEntryId(row.target_entry_id),
        reason: "unavailable-reference",
      })),
    };
  }

  public async purgeTrashEntry(input: PurgeTrashEntryCommand): Promise<PurgeTrashEntryOutcome> {
    const result = await this.execute(purgeTrashWritePlan(input), input.purgedAt);
    return { status: result.kind === "committed" ? "purged" : result.reason };
  }

  public async listDueTrash(
    now: UnixMilliseconds,
    limit: number,
  ): Promise<readonly DueTrashEntry[]> {
    const rows = await this.sql.all<{ id: string; revision: number; purge_at: number }>(
      `select e.id,d.revision,e.purge_at from content_entries e
       join content_snapshots d on d.id=e.draft_snapshot_id
       where ${retainedEntrySql("e")} and e.purge_at is not null and e.purge_at<=?
       order by e.purge_at,e.id limit ?`,
      now,
      assertPageSize(limit),
    );
    return rows.map(({ id, revision, purge_at }) => ({
      entryId: contentEntryId(id),
      expectedRevision: revision,
      purgeAt: unixMilliseconds(purge_at),
    }));
  }

  public async purgeDueTrashEntry(input: PurgeDueTrashEntryCommand): Promise<"purged" | "skipped"> {
    const result = await this.execute(purgeDueTrashWritePlan(input), input.now);
    return result.kind === "committed" ? "purged" : "skipped";
  }
}
