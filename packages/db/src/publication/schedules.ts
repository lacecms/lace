import {
  scheduleCandidateLimit,
  type Clock,
  type PublicationScheduleDiscoveryPort,
  type PublicationScheduleNotificationPort,
  type ScheduleExecutionSummaryPort,
  type ScheduleExecutionSummary,
  newPublicationSchedule,
  type PublicationSchedule,
  type PublicationScheduleReadPort,
  type PublicationScheduleWritePort,
  type ScheduleWriteResult,
  type StorePublicationSchedule,
} from "@lacecms/application";
import { ownedSchedule, settleCandidate, exhaustSchedule } from "./schedule-settlement.js";
import { scheduledPlan } from "./schedule-publication.js";
import type {
  ScheduleProcessingPort,
  ScheduleObservation,
  ScheduleProgress,
  ScheduleCandidateFailure,
  ScheduleLease,
  ScheduleManagementPort,
  ScheduleDecision,
  CancelAppointment,
  PreparedPublication,
} from "@lacecms/application";
import { inspection, inspected, managementPlan } from "./schedule-management.js";
import type { ExecuteWritePlan } from "../write-plan/plan.js";
import type { ContentReadSql } from "../reads/content-reader.js";
import { activeEntrySql } from "../shared/entry-membership.js";
import { readSchedule, listSchedules } from "./schedule-reads.js";
import type { ScheduleReaderPort, ScheduleListQuery } from "@lacecms/application";
import { scheduleValue } from "./schedule-row.js";
import { sqliteWriteError } from "../shared/write-errors.js";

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
    ScheduleReaderPort,
    PublicationScheduleReadPort,
    PublicationScheduleWritePort,
    ScheduleManagementPort,
    ScheduleProcessingPort,
    PublicationScheduleNotificationPort,
    ScheduleExecutionSummaryPort,
    PublicationScheduleDiscoveryPort
{
  public constructor(
    private readonly query: ContentReadSql["all"],
    private readonly execute: ExecuteWritePlan,
    private readonly nextId: () => string,
  ) {}

  public async claim(scheduleId: string, now: number): Promise<ScheduleLease | null> {
    const [row] = await this.query<Record<string, unknown>>(
      `update entry_publication_schedules set attempts=attempts+1,lease_generation=lease_generation+1,lease_until=?,updated_at=?
       where schedule_id=? and state='pending' and attempts<5 and requested_at<=? and process_at<=?
       and (lease_until is null or lease_until<=?) and exists(select 1 from content_entries e where e.id=entry_id and ${activeEntrySql("e")})
       returning *`,
      now + 60_000,
      now,
      scheduleId,
      now,
      now,
      now,
    );
    if (!row) return null;
    const claim = scheduleValue(row);
    if (claim.state !== "pending" || claim.leaseUntil === null)
      throw Error("Invalid schedule lease");
    return { ...claim, leaseUntil: claim.leaseUntil };
  }

  private async transition(
    statement: import("../write-plan/plan.js").WritePlanSql,
  ): Promise<ScheduleProgress> {
    const [row] = await this.query<{ state: PublicationSchedule["state"] }>(
      statement.sql,
      ...statement.params,
    );
    return row?.state ?? "skipped";
  }

  public recover(scheduleId: string, now: number) {
    return this.transition(
      exhaustSchedule(now, this.nextId(), {
        sql: `schedule_id=? and state='pending' and (lease_until is null or lease_until<=?) and process_at<=? and requested_at<=?
      and exists(select 1 from content_entries e where e.id=entry_id and ${activeEntrySql("e")})`,
        params: [scheduleId, now, now, now],
      }),
    );
  }

  public retry(lease: ScheduleLease, now: number) {
    const guard = ownedSchedule(lease, now);
    if (lease.attempts >= 5) return this.transition(exhaustSchedule(now, this.nextId(), guard));
    return this.transition({
      sql: `update entry_publication_schedules set process_at=?+60000*(1 << (attempts-1)),updated_at=?,lease_until=null
      where attempts<5 and ${guard.sql} returning state`,
      params: [now, now, ...guard.params],
    });
  }

  public async settle(
    lease: ScheduleLease,
    observed: ScheduleObservation,
    reason: ScheduleCandidateFailure | null,
    clock: Clock,
  ) {
    const state = await this.transition(
      settleCandidate(lease, observed, reason, clock.now(), this.nextId()),
    );
    return state === "skipped" ? this.retry(lease, clock.now()) : state;
  }

  public async publish(
    lease: ScheduleLease,
    prepared: PreparedPublication,
    clock: Clock,
  ): Promise<ScheduleProgress> {
    const now = clock.now();
    const result = await this.execute(
      scheduledPlan(lease, prepared, now, this.nextId(), this.nextId()),
      now,
    );
    if (result.kind === "committed") return "published";
    const { entry, structureHash, projectionHash } = prepared;
    return this.settle(
      lease,
      {
        draftId: entry.draft.id,
        revision: entry.draft.revision,
        modelKey: entry.model.key,
        structureHash,
        projectionHash,
      },
      result.reason,
      clock,
    );
  }

  public async inspect(entryId: string, actorId: string) {
    const read = inspection(entryId, actorId);
    const [row] = await this.query<Record<string, unknown>>(read.sql, ...read.params);
    return inspected(row!);
  }
  public async admit(
    input: StorePublicationSchedule,
    prepared: PreparedPublication,
  ): Promise<ScheduleDecision> {
    const { entry, command } = prepared;
    if (
      input.requestedAt <= input.now ||
      input.entryId !== entry.id ||
      command.entryId !== entry.id ||
      command.publishedBy.id !== input.command.actorId ||
      command.idempotency
    )
      return { kind: "invalid", reason: "input" };
    return this.manage(input, prepared);
  }
  public async cancel(input: CancelAppointment): Promise<ScheduleDecision> {
    if (!input.expectedVersion || !input.version || input.version === input.expectedVersion)
      return { kind: "conflict" };
    return this.manage(input);
  }
  private async manage(
    input: StorePublicationSchedule | CancelAppointment,
    prepared?: PreparedPublication,
  ): Promise<ScheduleDecision> {
    const result = await this.execute(managementPlan(input, prepared), input.now);
    if (result.kind === "rejected") return result.reason;
    return {
      kind: "accepted",
      schedule: scheduleValue(result.slots.schedule![0] as Record<string, unknown>),
    };
  }

  public readEntry(entryId: string) {
    return readSchedule(this.query, entryId);
  }

  public list(query: ScheduleListQuery) {
    return listSchedules(this.query, query);
  }

  public async load(entryId: string): Promise<PublicationSchedule | null> {
    const [row] = await this.query<Record<string, unknown>>(
      `select s.* from entry_publication_schedules s join content_entries e on e.id=s.entry_id
       where s.entry_id=? and ${activeEntrySql("e")}`,
      entryId,
    );
    return row ? scheduleValue(row) : null;
  }

  public async summary(scheduleId: string) {
    const [row] = await this.query<ScheduleExecutionSummary>(
      `select schedule_id as scheduleId, requested_at as requestedAt, attempts,
        process_at as processAt, state, reason, completed_at as completedAt, target_version as targetVersion
       from entry_publication_schedules where schedule_id=?`,
      scheduleId,
    );
    return row ?? null;
  }

  public async reserveNotifications(now: number) {
    const rows = await this.query<{ schedule_id: string }>(
      `update entry_publication_schedules set notify_at=?
       where schedule_id in (
         select s.schedule_id from entry_publication_schedules s
         join content_entries e on e.id=s.entry_id
         where s.state='pending' and s.notify_at<=? and s.process_at<=? and s.requested_at<=?
           and (s.lease_until is null or s.lease_until<=?) and ${activeEntrySql("e")}
         order by s.notify_at, s.schedule_id limit 4
       ) returning schedule_id`,
      now + 60_000,
      now,
      now,
      now,
      now,
    );
    return rows.map((row) => row.schedule_id);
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
