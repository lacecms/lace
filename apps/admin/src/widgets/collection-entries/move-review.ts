import type {
  ContentEntrySummaryDto,
  TrashGroupConfirmRequestDto,
  TrashReviewDto,
} from "@lacecms/contracts";

export type MoveCandidate = Pick<
  ContentEntrySummaryDto,
  "id" | "draftRevision" | "title" | "publishedSnapshotId"
>;
export type MoveReview = Extract<TrashReviewDto, { action: "move" }>;
export type MoveRow = MoveReview["rows"][number];

export function matchesSelection(
  review: MoveReview,
  modelKey: string,
  rows: readonly MoveCandidate[],
) {
  const selected = new Map(rows.map((item) => [item.id, item]));
  if (
    review.modelKey !== modelKey ||
    review.total !== selected.size ||
    review.rows.length !== selected.size
  )
    return false;
  return review.rows.every((row) => {
    const item = selected.get(row.entryId);
    selected.delete(row.entryId);
    return (
      item &&
      row.modelKey === modelKey &&
      row.expectedRevision === item.draftRevision &&
      row.publishedSnapshotId === (item.publishedSnapshotId ?? null) &&
      row.title === item.title
    );
  });
}

export function moveConfirmation(
  review: MoveReview,
  acceptDrafts: boolean,
  acceptLinks: boolean,
): TrashGroupConfirmRequestDto | undefined {
  const acknowledgments: NonNullable<TrashGroupConfirmRequestDto["acknowledgments"]> = [];
  for (const { entryId, typedReferences, urlLinks } of review.rows) {
    const drafts = typedReferences.draftUseCount > 0;
    const links = urlLinks.publishedVisibleCount > 0;
    if (drafts && (!acceptDrafts || !typedReferences.receipt)) return;
    if (links && !acceptLinks) return;
    if (!drafts && !links) continue;
    acknowledgments.push({
      entryId,
      ...(drafts && {
        draftReferences: {
          receipt: typedReferences.receipt!,
          acknowledgeDraftReferences: true,
        },
      }),
      ...(links && {
        publishedLinks: {
          receipt: urlLinks.receipt,
          acknowledgePublishedLinks: true,
        },
      }),
    });
  }
  return {
    reviewId: review.reviewId,
    confirmed: true,
    ...(acknowledgments.length && { acknowledgments }),
  };
}
