import type { OutboxEventRequest } from "@lacecms/application";
import { enqueueRequests } from "./enqueue-events.js";
import type { WritePlanGuard, WritePlanResult, WritePlanStatement } from "./plan.js";

export { PENDING_SITE_BUILD_SQL } from "./enqueue-events.js";

export function publicStateIncrementStatement(
  guard: WritePlanGuard,
  requestedAt: number,
): WritePlanStatement {
  return {
    checkpoint: "public-state",
    sql: `insert into published_state (singleton_key, version, updated_at) select 1, 1, ? where ${guard.sql} on conflict(singleton_key) do update set version=version+1, updated_at=excluded.updated_at`,
    params: [requestedAt, ...guard.params],
  };
}

/** Reuse the enqueue projection for the version read when a build was requested. */
export function publicationBuildStatements(
  events: readonly OutboxEventRequest[],
  eventIds: readonly string[],
  guard: WritePlanGuard,
  requireEnqueue = false,
): readonly WritePlanStatement[] {
  const statements = enqueueRequests(events, eventIds, guard, requireEnqueue);
  return statements.some((statement) => statement.slot === "queue")
    ? statements
    : [
        ...statements,
        {
          slot: "build",
          sql: "select coalesce((select version from published_state where singleton_key=1),0) as version",
          params: [],
        },
      ];
}

export function committedPublicationBuild(
  result: Extract<WritePlanResult<unknown>, { kind: "committed" }>,
) {
  const queue = result.slots.queue?.[0] as
    | { pending_id: string | null; version: number }
    | undefined;
  const version = queue ?? (result.slots.build?.[0] as { version: number } | undefined);
  if (version === undefined) return undefined;
  return {
    targetVersion: version.version,
    ...(result.committedOutboxWork && queue?.pending_id != null
      ? { eventId: queue.pending_id }
      : {}),
  };
}
