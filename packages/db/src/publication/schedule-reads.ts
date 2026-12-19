import {
  actorDisplayName,
  type ScheduleSummary,
  type ScheduleListQuery,
  type ScheduleListItem,
} from "@lacecms/application";
import { actorId } from "@lacecms/domain";
import type { ContentReadSql } from "../reads/content-reader.js";
import { activeEntrySql } from "../shared/entry-membership.js";
import { assertPageSize } from "../shared/values.js";
import {
  encodeCursor,
  operationalPage,
  operationalCursor,
  invalidOperationalCursor,
} from "../shared/cursors.js";

type Query = ContentReadSql["all"];
const fields = `s.version, s.schedule_id, s.scheduler_id, p.display_name,
 s.state, s.requested_at, s.completed_at, s.revision, s.target_version, s.reason`;
const profile = "left join content_actor_profiles p on p.actor_id=s.scheduler_id";
interface Row {
  version: string;
  schedule_id: string;
  scheduler_id: string;
  display_name: string | null;
  state: ScheduleSummary["state"];
  requested_at: number;
  completed_at: number | null;
  revision: number | null;
  target_version: number | null;
  reason: ScheduleSummary["reason"];
}

function summary(row: Row): ScheduleSummary {
  return {
    version: row.version,
    scheduleId: row.schedule_id,
    scheduler: {
      id: actorId(row.scheduler_id),
      displayName: actorDisplayName(row.scheduler_id, row.display_name),
    },
    state: row.state,
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
    revision: row.revision,
    targetVersion: row.target_version,
    reason: row.reason,
  };
}

export async function readSchedule(
  query: Query,
  entryId: string,
): Promise<"missing" | ScheduleSummary | null> {
  const [row] = await query<Row | { schedule_id: null }>(
    `select ${fields} from content_entries e
 left join entry_publication_schedules s on s.entry_id=e.id ${profile}
 where e.id=? and ${activeEntrySql("e")}`,
    entryId,
  );
  if (!row) return "missing";
  return row.schedule_id === null ? null : summary(row);
}

interface ListRow extends Row {
  entry_id: string;
  title: string;
  model_key: string;
  label: string;
}

export async function listSchedules(query: Query, input: ScheduleListQuery) {
  const limit = assertPageSize(input.limit);
  const pending = input.view === "pending";
  const kind = "publication-schedules:" + input.view;
  const column = pending ? "requested_at" : "completed_at";
  const order = pending ? "asc" : "desc";
  const filter = pending ? "s.state='pending'" : "s.completed_at is not null";
  const cursor = operationalCursor(input.after, kind);
  const seek = cursor ? `and (s.${column},s.schedule_id) ${pending ? ">" : "<"} (?,?)` : "";
  const page = `select ${fields}, s.entry_id, d.title, e.model_key, m.label
 from entry_publication_schedules s join content_entries e on e.id=s.entry_id
 join content_models m on m.key=e.model_key
 join content_snapshots d on d.id=e.draft_snapshot_id ${profile}
 where ${filter} and ${activeEntrySql("e")}
   ${seek}
 order by s.${column} ${order}, s.schedule_id ${order} limit ?`;
  // A valid boundary with no successors produces a single null row.
  const rows = cursor
    ? await query<ListRow | { schedule_id: null }>(
        `
 with boundary as (
   select 1 from entry_publication_schedules s join content_entries e on e.id=s.entry_id
   where ${filter} and ${activeEntrySql("e")} and s.${column}=? and s.schedule_id=?
 ), page as (${page})
 select page.* from boundary left join page on true
 order by page.${column} ${order},page.schedule_id ${order}`,
        cursor.timestamp,
        cursor.id,
        cursor.timestamp,
        cursor.id,
        limit + 1,
      )
    : await query<ListRow>(page, limit + 1);
  if (cursor && !rows.length) invalidOperationalCursor();
  return operationalPage(
    rows.filter((row): row is ListRow => row.schedule_id !== null),
    limit,
    (row) => encodeCursor(kind, row[column]!, row.schedule_id),
    (row): ScheduleListItem => ({
      ...summary(row),
      entryId: row.entry_id,
      title: row.title,
      modelKey: row.model_key,
      modelLabel: row.label,
    }),
  );
}
