import { useLayoutEffect, useState } from "react";
import {
  LinkImpactReview,
  ReferenceImpactReview,
  useLinkImpactReview,
  useReferenceImpactReview,
} from "../../../entities/content/index.js";
import { Button } from "../../../shared/ui/Button/index.js";
import type { MoveRow } from "../move-review.js";

type Props = {
  row: MoveRow;
  onNavigate(): void;
  report(entryId: string, blocked: boolean): void;
};

/** Fetch source and location pages only for entries the writer inspects.
 * Group consent always belongs to the original review, never a later lookup. */
function Details({ row, onNavigate, report }: Props) {
  const links = useLinkImpactReview(row.entryId, "delete", true);
  const refs = useReferenceImpactReview(row.entryId, "delete", true);
  const hasBlockers = row.typedReferences.publishedBlockerCount > 0;
  const hasDrafts = row.typedReferences.draftUseCount > 0;
  const changed =
    (links.settled && links.receipt !== row.urlLinks.receipt) ||
    (refs.settled &&
      (refs.first?.hasPublishedBlockers !== hasBlockers ||
        refs.first?.hasDraftUsages !== hasDrafts ||
        (!refs.first?.hasPublishedBlockers &&
          refs.first?.receipt !== row.typedReferences.receipt)));
  const blocked = changed || !links.settled || !refs.settled;
  useLayoutEffect(() => {
    report(row.entryId, blocked);
  }, [report, row.entryId, blocked]);
  if (changed) return <p role="alert">Impact changed. Cancel and review the selection again.</p>;
  return (
    <div className="grid gap-3">
      <LinkImpactReview review={links} inspect />
      <ReferenceImpactReview review={refs} inspect onNavigate={onNavigate} />
    </div>
  );
}

export function MoveImpact(props: Props) {
  const { row } = props;
  const [inspect, setInspect] = useState(false);
  const { typedReferences: refs, urlLinks: links } = row;
  const risks = [
    refs.publishedBlockerCount && `Published reference blockers: ${refs.publishedBlockerCount}`,
    refs.draftUseCount && `Draft references: ${refs.draftUseCount}`,
    links.publishedVisibleCount && `Visible published links: ${links.publishedVisibleCount}`,
    links.publishedHiddenCount && `Hidden published links: ${links.publishedHiddenCount}`,
    links.draftUseCount && `Draft links: ${links.draftUseCount}`,
  ].filter(Boolean);
  return (
    <li className="grid justify-items-start gap-1 wrap-anywhere">
      <span>
        <strong>{row.title}</strong> · Revision {row.expectedRevision} ·{" "}
        {row.publishedSnapshotId ? "Published" : "Draft only"}
      </span>
      {risks.length > 0 && (
        <>
          <span>{risks.join(" · ")}</span>
          {inspect ? (
            <Details {...props} />
          ) : (
            <Button
              size="sm"
              variant="outline"
              aria-label={`Show impact for ${row.title}`}
              onClick={() => setInspect(true)}
            >
              Show impact
            </Button>
          )}
        </>
      )}
    </li>
  );
}
