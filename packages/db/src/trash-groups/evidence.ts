import { encodeLinkImpactReceipt, encodeReferenceImpactReceipt } from "@lacecms/application";
import type { TrashMoveReviewRow, TrashReviewedEntry } from "@lacecms/application";
import { contentEntryId, contentModelKey, contentSnapshotId } from "@lacecms/domain";
import type { ActorId } from "@lacecms/domain";
import { activeEntrySql } from "../shared/entry-membership.js";

export const graphRevisionSql = "(select revision from content_link_state where singleton_key=1)";

/** The caller supplies indexed target IDs. A witness is limited to one snapshot and purpose.
 * Canonically ordered tuples permit exact equality in SQLite and D1, including visibility changes.
 */
export function moveSourcesSql(targets: string, sourceCondition = "1") {
  return `select target_entry_id,source_entry_id,snapshot_id,kind,phase,
    json_group_array(json_array(source_key,area,field_path,delivered) order by source_key,area,field_path) as locations_hash,
    count(*) as usage_count,sum(delivered) as delivered_count
    from (
      select r.*,e.id as source_entry_id,
        case r.purpose when 'reference' then 'typed-reference' else 'url-link' end as kind,
        case when e.draft_snapshot_id=r.snapshot_id then 'draft' else 'published' end as phase
      from content_entry_link_references r join content_snapshots s on s.id=r.snapshot_id
      join content_entries e on e.id=s.entry_id
      where r.target_entry_id in (${targets}) and e.id<>r.target_entry_id and ${activeEntrySql("e")}
        and (e.draft_snapshot_id=r.snapshot_id or e.published_snapshot_id=r.snapshot_id)
        and (${sourceCondition})
    ) group by target_entry_id,source_entry_id,snapshot_id,kind,phase`;
}

export interface ReviewItemRow {
  readonly entry_id: string;
  readonly model_key: string;
  readonly title: string;
  readonly revision: number;
  readonly published_snapshot_id: string | null;
  readonly impact_json: string | null;
}

type ImpactCounts = {
  readonly draftReferences: number;
  readonly publishedBlockers: number;
  readonly draftLinks: number;
  readonly publishedVisible: number;
  readonly publishedHidden: number;
};

export function reviewedEntry(row: ReviewItemRow): TrashReviewedEntry {
  return {
    entryId: contentEntryId(row.entry_id),
    modelKey: contentModelKey(row.model_key),
    title: row.title,
    expectedRevision: row.revision,
  };
}

export function moveReviewRow(
  row: ReviewItemRow,
  actorId: ActorId,
  graphRevision: number,
): TrashMoveReviewRow {
  const identity = reviewedEntry(row);
  const publishedSnapshotId =
    row.published_snapshot_id === null ? null : contentSnapshotId(row.published_snapshot_id);
  const counts = JSON.parse(row.impact_json!) as ImpactCounts;
  const evidence = {
    version: 1,
    action: "delete",
    actorId,
    targetId: identity.entryId,
    draftRevision: identity.expectedRevision,
    graphRevision,
    publishedSnapshotId,
  } as const;
  return {
    ...identity,
    publishedSnapshotId,
    typedReferences: {
      publishedBlockerCount: counts.publishedBlockers,
      draftUseCount: counts.draftReferences,
      ...(counts.draftReferences === 0 ? {} : { receipt: encodeReferenceImpactReceipt(evidence) }),
    },
    urlLinks: {
      draftUseCount: counts.draftLinks,
      publishedVisibleCount: counts.publishedVisible,
      publishedHiddenCount: counts.publishedHidden,
      receipt: encodeLinkImpactReceipt(evidence),
    },
  };
}

export const reviewItemColumns =
  "entry_id,model_key,title,revision,published_snapshot_id,impact_json";
