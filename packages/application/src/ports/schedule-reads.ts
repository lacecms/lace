import type { ActorSummary } from "../shared/actors.js";
import type { CursorPage, CursorPageInput } from "../shared/pagination.js";
import type { PublicationSchedule } from "./publication-schedules.js";

/** Only editorial fields. Management and processor internals never cross this port. */
export type ScheduleSummary = Pick<
  PublicationSchedule,
  | "scheduleId"
  | "version"
  | "requestedAt"
  | "state"
  | "completedAt"
  | "revision"
  | "targetVersion"
  | "reason"
> & { readonly scheduler: ActorSummary };

export interface ScheduleListItem extends ScheduleSummary {
  readonly entryId: string;
  readonly title: string;
  readonly modelKey: string;
  readonly modelLabel: string;
}

export interface ScheduleListQuery extends CursorPageInput {
  readonly view: "pending" | "results";
}

export interface ScheduleReaderPort {
  /** Null represents an active entry with no record. */
  readEntry(entryId: string): Promise<"missing" | ScheduleSummary | null>;
  list(query: ScheduleListQuery): Promise<CursorPage<ScheduleListItem>>;
}
