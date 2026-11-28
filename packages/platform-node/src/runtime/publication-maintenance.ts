import { advancePublicationGroup, type Clock, type ContentUseCases } from "@lacecms/application";
import type { NodeContentRepository } from "@lacecms/db/node";

/** One claim and one row or closure per poll. Stop/drain waits for this promise. */
export function publicationMaintenance(
  groups: NodeContentRepository["publicationGroups"],
  content: ContentUseCases,
  clock: Clock,
) {
  let nextPurge = 0;
  return async () => {
    const now = clock.now();
    const [groupId] = await groups.due(now, 1);
    if (groupId !== undefined) {
      const lease = await groups.claim(groupId, clock.now());
      if (lease) {
        try {
          if (await advancePublicationGroup(groups, lease, content, () => clock.now())) {
            const summary = await groups.completionSummary(groupId);
            console.info(
              JSON.stringify({
                component: "publication-group",
                groupId,
                outcome: "closed",
                ...summary,
              }),
            );
          }
        } catch {
          console.error(
            JSON.stringify({ component: "publication-group", groupId, outcome: "interrupted" }),
          );
          // The durable lease expires even when the outcome of a write is uncertain.
        }
      }
    }
    if (now >= nextPurge) {
      await groups.purge(now);
      nextPurge = now + 60_000;
    }
  };
}
