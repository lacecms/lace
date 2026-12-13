import { EntryTrashGroupUseCases } from "@lacecms/application";
import type { ConfirmTrashGroup, TrashReview, TrashReviewScope } from "@lacecms/application";
import { unixMilliseconds, type Actor, type ContentEntry } from "@lacecms/domain";
import { openReferenceFixture } from "../links/entry-references.js";
import { admin, editor, seedSessionActor, type RepositoryContractRuntime } from "../shared.js";

export const selection = (...entries: readonly ContentEntry[]) =>
  entries.map(({ id, draft }) => ({ entryId: id, expectedRevision: draft.revision }));

export async function trashGroupFixture(runtime: RepositoryContractRuntime) {
  const fixture = await openReferenceFixture(runtime);
  await seedSessionActor(fixture.sql, admin);
  await seedSessionActor(fixture.sql, editor);
  let time = unixMilliseconds(1_000);
  const clock = { now: () => time };
  return {
    ...fixture,
    setTime: (now: number) => {
      time = unixMilliseconds(now);
    },
    clock,
    groups: new EntryTrashGroupUseCases(clock, fixture.repository.trashGroups),
  };
}

export function confirmReview(review: TrashReview, requestKey: string): ConfirmTrashGroup {
  return {
    reviewId: review.reviewId,
    requestKey,
    confirmed: true,
    ...(review.action === "purge" || review.action === "empty" ? { confirmation: "DELETE" } : {}),
    ...(review.action !== "move"
      ? {}
      : {
          acknowledgments: review.rows.flatMap((row) => {
            const draft = row.typedReferences.receipt;
            const needsLinks = row.urlLinks.publishedVisibleCount > 0;
            return draft === undefined && !needsLinks
              ? []
              : [
                  {
                    entryId: row.entryId,
                    ...(draft === undefined
                      ? {}
                      : {
                          draftReferences: {
                            receipt: draft,
                            acknowledgeDraftReferences: true as const,
                          },
                        }),
                    ...(!needsLinks
                      ? {}
                      : {
                          publishedLinks: {
                            receipt: row.urlLinks.receipt,
                            acknowledgePublishedLinks: true as const,
                          },
                        }),
                  },
                ];
          }),
        }),
  };
}

export async function admit(
  groups: EntryTrashGroupUseCases,
  actor: Actor,
  requestKey: string,
  scope: TrashReviewScope,
) {
  const review = await groups.review(actor, scope);
  if (review.status !== "reviewed") throw new Error(`Review returned ${review.status}.`);
  const result = await groups.confirm(actor, confirmReview(review.review, requestKey));
  if (result.status !== "accepted") throw new Error(`Admission returned ${result.status}.`);
  return result.groupId;
}
