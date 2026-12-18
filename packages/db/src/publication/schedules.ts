import {
  isPublicationSchedule,
  scheduleCandidateLimit,
  type PublicationScheduleDiscoveryPort,
  newPublicationSchedule,
  type PublicationSchedule,
  type PublicationScheduleReadPort,
  type PublicationScheduleWritePort,
  type ScheduleWriteResult,
  type StorePublicationSchedule,
} from "@lacecms/application";
import type { ContentReadSql } from "../reads/content-reader.js";
import { activeEntrySql } from "../shared/entry-membership.js";
import { failure } from "../shared/failures.js";
import { sqliteWriteError } from "../shared/write-errors.js";

function scheduleValue(row: Record<string, unknown>): PublicationSchedule {
  const value = {
    entryId: row.entry_id,
    scheduleId: row.schedule_id,
    version: row.version,
    schedulerId: row.scheduler_id,
    requestedAt: row.requested_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    command: {
      operation: row.operation,
      actorId: row.actor_id,
      requestKey: row.request_key,
      inputDigest: row.input_digest,
    },
    state: row.state,
    processAt: row.process_at,
    notifyAt: row.notify_at,
    attempts: row.attempts,
    leaseGeneration: row.lease_generation,
    leaseUntil: row.lease_until,
    completedAt: row.completed_at,
    revision: row.revision,
    targetVersion: row.target_version,
    reason: row.reason,
  };
  if (!isPublicationSchedule(value)) failure("Invalid stored publication schedule.");
  return value;
}

const create = `insert into entry_publication_schedules
  (schedule_id, version, scheduler_id, requested_at, created_at, updated_at, operation, actor_id,
   request_key, input_digest, process_at, notify_at, state, entry_id)
  select ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', e.id
  from content_entries e where e.id=? and ${activeEntrySql("e")}
  on conflict do nothing returning entry_id`;

const replace = `update entry_publication_schedules set
  schedule_id=?, version=?, scheduler_id=?, requested_at=?, created_at=?, updated_at=?,
  operation=?, actor_id=?, request_key=?, input_digest=?, process_at=?, notify_at=?,
  state='pending', attempts=0, lease_generation=0, lease_until=null, completed_at=null,
  revision=null, target_version=null, reason=null
  where entry_id=? and version=?
    and exists(select 1 from content_entries e where e.id=entry_id and ${activeEntrySql("e")})
    and not exists(select 1 from entry_publication_schedules where schedule_id=?)
  returning entry_id`;

/** Single-statement guards and RETURNING work identically on SQLite and D1. */
export class SqlPublicationSchedules
  implements
    PublicationScheduleReadPort,
    PublicationScheduleWritePort,
    PublicationScheduleDiscoveryPort
{
  public constructor(private readonly query: ContentReadSql["all"]) {}

  public async load(entryId: string): Promise<PublicationSchedule | null> {
    const [row] = await this.query<Record<string, unknown>>(
      `select s.* from entry_publication_schedules s join content_entries e on e.id=s.entry_id
       where s.entry_id=? and ${activeEntrySql("e")}`,
      entryId,
    );
    return row ? scheduleValue(row) : null;
  }

  public async candidates(clock: "processing" | "notification", now: number, limit: number) {
    const column = clock === "processing" ? "process_at" : "notify_at";
    const rows = await this.query<{ schedule_id: string }>(
      `select s.schedule_id from entry_publication_schedules s
       join content_entries e on e.id=s.entry_id
       where s.state='pending' and s.${column}<=? and s.requested_at<=?
         and (s.lease_until is null or s.lease_until<=?) and ${activeEntrySql("e")}
       order by s.${column}, s.schedule_id limit ?`,
      now,
      now,
      now,
      scheduleCandidateLimit(now, limit),
    );
    return rows.map((row) => row.schedule_id);
  }

  public async store(input: StorePublicationSchedule): Promise<ScheduleWriteResult> {
    const s = newPublicationSchedule(input);
    const params = [
      s.scheduleId,
      s.version,
      s.schedulerId,
      s.requestedAt,
      s.createdAt,
      s.updatedAt,
      s.command.operation,
      s.command.actorId,
      s.command.requestKey,
      s.command.inputDigest,
      s.processAt,
      s.notifyAt,
      s.entryId,
    ];
    try {
      const rows =
        input.expectedVersion === null
          ? await this.query(create, ...params)
          : await this.query(replace, ...params, input.expectedVersion, s.scheduleId);
      return rows.length ? { kind: "stored", schedule: s } : { kind: "conflict" };
    } catch (error) {
      return sqliteWriteError(error, false, "Publication schedule");
    }
  }
}
