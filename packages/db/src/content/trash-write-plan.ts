import type {
  PurgeDueTrashEntryCommand,
  PurgeTrashEntryCommand,
  RestoreTrashEntryCommand,
  TrashEntryRevision,
} from "@lacecms/application";
import { referenceGraphGuard } from "../links/reference-admission.js";
import { referenceGraphProofSql } from "../links/reference-graph.js";
import {
  activeEntrySql,
  retainedEntrySql,
  trashSessionAuthority,
} from "../shared/entry-membership.js";
import type {
  WritePlan,
  WritePlanGuard,
  WritePlanSql,
  WritePlanStatement,
} from "../write-plan/plan.js";
import { BLOCK_COLUMNS_SQL } from "./blocks.js";
import { SNAPSHOT_COLUMNS_SQL } from "./snapshot-columns.js";

export interface TrashModelBaseline {
  readonly kind: string;
  readonly version: number;
  readonly structureHash: string;
  readonly projectionHash: string;
}

type TrashRestoreWrite = Omit<RestoreTrashEntryCommand, "restoredBy"> & {
  readonly restoredBy: Pick<RestoreTrashEntryCommand["restoredBy"], "id" | "authority">;
};

const outcomes = {
  forbidden: 2,
  missing: 3,
  stale: 4,
  "incompatible-model": 5,
  "invalid-graph": 6,
  "confirmation-mismatch": 7,
  "not-due": 8,
} as const;
type TrashMiss = keyof typeof outcomes;

const retainedDraft = `from content_entries e join content_snapshots d on d.id=e.draft_snapshot_id
  where e.id=? and ${retainedEntrySql("e")}`;

export function trashRestoreModelQuery(input: TrashRestoreWrite): WritePlanSql {
  const authority = trashSessionAuthority(input.restoredBy, ["content:write"]);
  return {
    sql: `select e.model_key ${retainedDraft} and d.revision=? and ${authority.sql}`,
    params: [input.entryId, input.expectedRevision, ...authority.params],
  };
}

function trashWritePlan<Miss extends TrashMiss>(
  input: TrashEntryRevision,
  authority: WritePlanSql,
  checks: readonly (readonly [Miss, WritePlanSql])[],
  statements: WritePlan<"forbidden" | "missing" | "stale" | Miss>["statements"],
  maxRevision = Number.MAX_SAFE_INTEGER,
): WritePlan<"forbidden" | "missing" | "stale" | Miss> {
  const admissionOutcome = {
    sql: `with retained(revision, title, model_key, purge_at) as materialized (
      select d.revision,d.title,e.model_key,e.purge_at ${retainedDraft}
    ) select case
      when not (${authority.sql}) then ${outcomes.forbidden}
      when not exists(select 1 from retained) then ${outcomes.missing}
      when not exists(select 1 from retained where revision=? and revision<=?) then ${outcomes.stale}
      ${checks.map(([reason, check]) => `when not (${check.sql}) then ${outcomes[reason]}`).join("\n")}
      else 1 end`,
    params: [
      input.entryId,
      ...authority.params,
      input.expectedRevision,
      maxRevision,
      ...checks.flatMap(([, check]) => check.params),
    ],
  };
  const misses = ["forbidden", "missing", "stale", ...checks.map(([reason]) => reason)] as const;
  return {
    admission: { sql: `(${admissionOutcome.sql})=1`, params: admissionOutcome.params },
    admissionOutcome,
    diagnoseOutcome(outcome) {
      const miss = misses.find((reason) => outcomes[reason] === outcome);
      if (miss === undefined) throw new Error("Unexpected Trash write outcome.");
      return miss;
    },
    diagnostics: {},
    diagnose() {
      throw new Error("Trash writes require atomic admission outcomes.");
    },
    statements,
  };
}

function trashTransition(guard: WritePlanGuard): readonly WritePlanStatement[] {
  return [
    {
      checkpoint: "trash.membership",
      sql: `update entry_trash_state set version=version+1 where singleton_key=1 and ${guard.sql}`,
      params: guard.params,
      expectedChanges: 1,
    },
    {
      sql: `update content_link_state set revision=revision+1 where singleton_key=1 and ${guard.sql}`,
      params: guard.params,
      expectedChanges: 1,
    },
  ];
}

export function restoreTrashWritePlan(
  input: TrashRestoreWrite,
  model: { readonly key: string; readonly baseline: TrashModelBaseline } | undefined,
  includeDraft = true,
) {
  const compatible =
    model?.baseline.kind !== "collection"
      ? { sql: "0", params: [] }
      : {
          sql: `exists(select 1 from retained r join content_models m on m.key=r.model_key
          where m.key=? and m.kind='collection' and m.config_version=?
            and m.structure_hash=? and m.projection_hash=?)`,
          params: [
            model.key,
            model.baseline.version,
            model.baseline.structureHash,
            model.baseline.projectionHash,
          ],
        };
  const graph = referenceGraphGuard({
    sql: referenceGraphProofSql("draft", { subject: "?" }, false),
    params: [input.entryId],
  });
  const draftId = "(select draft_snapshot_id from content_entries where id=?)";
  return trashWritePlan(
    input,
    trashSessionAuthority(input.restoredBy, ["content:write"]),
    [
      ["incompatible-model", compatible],
      ["invalid-graph", graph],
    ],
    (guard) => [
      ...trashTransition(guard),
      {
        checkpoint: "restore.draft",
        sql: `update content_snapshots set revision=revision+1 where id=${draftId} and ${guard.sql}`,
        params: [input.entryId, ...guard.params],
        expectedChanges: 1,
      },
      {
        checkpoint: "restore.entry",
        sql: `update content_entries set deleted_at=null,deleted_by=null,purge_at=null,trash_sequence=null,
          updated_at=? where id=? and ${guard.sql}`,
        params: [input.restoredAt, input.entryId, ...guard.params],
        expectedChanges: 1,
      },
      ...(includeDraft
        ? [
            {
              slot: "draft",
              sql: `${SNAPSHOT_COLUMNS_SQL} where s.id=${draftId} and ${guard.sql}`,
              params: [input.entryId, ...guard.params],
            },
            {
              slot: "blocks",
              sql: `${BLOCK_COLUMNS_SQL} where snapshot_id=${draftId} and ${guard.sql} order by position,rowid`,
              params: [input.entryId, ...guard.params],
            },
            {
              slot: "warnings",
              sql: trashRestoreWarningsSql(draftId, guard.sql),
              params: [input.entryId, ...guard.params],
            },
          ]
        : []),
    ],
    Number.MAX_SAFE_INTEGER - 1,
  );
}

/** Prefix the stored field pointer with its location in the restored draft. */
export function trashRestoreWarningsSql(snapshot: string, guard = "1") {
  return `select (case when r.area='fields' then '/fields' else '/blocks/' ||
    (case when b.block_key is null then -1 else (select count(*) from content_blocks prior
      where prior.snapshot_id=b.snapshot_id and (prior.position,prior.rowid)<(b.position,b.rowid)) end) || '/data' end) ||
    r.field_path as path,r.target_entry_id as targetId,'unavailable-reference' as reason
    from content_entry_link_references r left join content_entries target
      on target.id=r.target_entry_id and ${activeEntrySql("target")}
    left join content_blocks b on b.snapshot_id=r.snapshot_id and b.block_key=r.source_key and r.area='data'
    where r.snapshot_id=${snapshot} and r.purpose='reference' and target.id is null and ${guard}
    order by r.source_key,r.area,r.field_path`;
}

export function deleteRetainedEntry(
  entryId: string,
  guard: WritePlanGuard,
): readonly WritePlanStatement[] {
  return [
    ...trashTransition(guard),
    {
      checkpoint: "purge.entry",
      sql: `delete from content_entries where id=? and ${guard.sql}`,
      params: [entryId, ...guard.params],
      expectedChanges: 1,
    },
  ];
}

export function purgeTrashWritePlan(input: PurgeTrashEntryCommand) {
  return trashWritePlan(
    input,
    trashSessionAuthority(input.purgedBy, ["content:purge"]),
    [
      [
        "confirmation-mismatch",
        {
          sql: "exists(select 1 from retained where title=? collate binary)",
          params: [input.confirmation],
        },
      ],
    ],
    (guard) => deleteRetainedEntry(input.entryId, guard),
  );
}

/** The group fence supplies reviewed consent and the exact durable membership. */
export function purgeReviewedTrashWritePlan(input: TrashEntryRevision, authority: WritePlanSql) {
  return trashWritePlan(input, authority, [], (guard) => deleteRetainedEntry(input.entryId, guard));
}

export function purgeDueTrashWritePlan(input: PurgeDueTrashEntryCommand) {
  return trashWritePlan(
    input,
    { sql: "1", params: [] },
    [
      [
        "not-due",
        {
          sql: "exists(select 1 from retained where purge_at=? and purge_at<=?)",
          params: [input.purgeAt, input.now],
        },
      ],
    ],
    (guard) => deleteRetainedEntry(input.entryId, guard),
  );
}
