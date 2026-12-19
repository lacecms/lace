import { MAX_PAGE_SIZE } from "@lacecms/content";

export interface ScheduleCommandIdentity {
  readonly operation: "schedule" | "cancel";
  readonly actorId: string;
  readonly requestKey: string;
  readonly inputDigest: string;
}

interface Appointment {
  readonly entryId: string;
  readonly scheduleId: string;
  readonly version: string;
  readonly schedulerId: string;
  readonly requestedAt: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly command: ScheduleCommandIdentity;
  readonly attempts: number;
  readonly leaseGeneration: number;
}

export interface PendingPublicationSchedule extends Appointment {
  readonly state: "pending";
  readonly processAt: number;
  readonly notifyAt: number;
  readonly leaseUntil: number | null;
  readonly completedAt: null;
  readonly revision: null;
  readonly targetVersion: null;
  readonly reason: null;
}

export const scheduleFailureReasons = [
  "authority_lost",
  "invalid_draft",
  "route_conflict",
  "dependency_unavailable",
  "attempts_exhausted",
] as const;
export const scheduleCancellationReasons = [
  "manual",
  "published",
  "unpublished",
  "trashed",
] as const;

export type CompletedPublicationSchedule = Appointment & {
  readonly processAt: null;
  readonly notifyAt: null;
  readonly leaseUntil: null;
  readonly completedAt: number;
} & (
    | {
        readonly state: "published";
        readonly revision: number;
        readonly targetVersion: number;
        readonly reason: null;
      }
    | {
        readonly state: "current";
        readonly revision: number;
        readonly targetVersion: null;
        readonly reason: null;
      }
    | {
        readonly state: "failed";
        readonly revision: null;
        readonly targetVersion: null;
        readonly reason: (typeof scheduleFailureReasons)[number];
      }
    | {
        readonly state: "cancelled";
        readonly revision: null;
        readonly targetVersion: null;
        readonly reason: (typeof scheduleCancellationReasons)[number];
      }
  );

export type PublicationSchedule = PendingPublicationSchedule | CompletedPublicationSchedule;

export interface StorePublicationSchedule {
  /** Null requires absence. Supply fresh schedule and version IDs on every write. */
  readonly expectedVersion: string | null;
  readonly entryId: string;
  readonly scheduleId: string;
  readonly version: string;
  readonly requestedAt: number;
  readonly now: number;
  readonly command: ScheduleCommandIdentity & { readonly operation: "schedule" };
}

export type ScheduleWriteResult =
  | { readonly kind: "stored"; readonly schedule: PendingPublicationSchedule }
  | { readonly kind: "conflict" };

export interface PublicationScheduleWritePort {
  store(input: StorePublicationSchedule): Promise<ScheduleWriteResult>;
}

export interface PublicationScheduleReadPort {
  /** Detached metadata for active entries only. */
  load(entryId: string): Promise<PublicationSchedule | null>;
}

export interface PublicationScheduleNotificationPort {
  reserveNotifications(now: number): Promise<readonly string[]>;
}

export interface PublicationScheduleDiscoveryPort {
  /** Read-only IDs, ordered by the selected eligibility clock and then ID. */
  candidates(
    clock: "processing" | "notification",
    now: number,
    limit: number,
  ): Promise<readonly string[]>;
}

function natural(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function present(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function permitted(reasons: readonly string[], value: unknown) {
  return typeof value === "string" && reasons.includes(value);
}

/** Check untrusted persisted values before exposing a discriminated outcome. */
export function isPublicationSchedule(s: unknown): s is PublicationSchedule {
  if (!record(s) || !record(s.command)) return false;
  const c = s.command;
  if (
    ![
      s.entryId,
      s.scheduleId,
      s.version,
      s.schedulerId,
      c.actorId,
      c.requestKey,
      c.inputDigest,
    ].every(present) ||
    !natural(s.requestedAt) ||
    !natural(s.createdAt) ||
    !natural(s.updatedAt) ||
    s.createdAt > s.updatedAt ||
    !natural(s.attempts) ||
    !natural(s.leaseGeneration)
  )
    return false;

  if (s.state === "cancelled" && s.reason === "manual") {
    if (c.operation !== "cancel") return false;
  } else if (c.operation !== "schedule" || c.actorId !== s.schedulerId) return false;

  if (s.state === "pending") {
    return (
      natural(s.processAt) &&
      natural(s.notifyAt) &&
      (s.leaseUntil === null || natural(s.leaseUntil)) &&
      s.completedAt === null &&
      s.revision === null &&
      s.targetVersion === null &&
      s.reason === null
    );
  }
  if (
    s.processAt !== null ||
    s.notifyAt !== null ||
    s.leaseUntil !== null ||
    !natural(s.completedAt) ||
    s.completedAt < s.createdAt ||
    s.completedAt > s.updatedAt
  )
    return false;

  switch (s.state) {
    case "published":
    case "current":
      return (
        s.completedAt >= s.requestedAt &&
        natural(s.revision) &&
        s.revision > 0 &&
        s.reason === null &&
        (s.state === "published"
          ? natural(s.targetVersion) && s.targetVersion > 0
          : s.targetVersion === null)
      );
    case "failed":
    case "cancelled":
      return (
        s.revision === null &&
        s.targetVersion === null &&
        permitted(
          s.state === "failed" ? scheduleFailureReasons : scheduleCancellationReasons,
          s.reason,
        )
      );
    default:
      return false;
  }
}

export function newPublicationSchedule(
  input: StorePublicationSchedule,
): PendingPublicationSchedule {
  const { entryId, scheduleId, version, now, requestedAt, command, expectedVersion } = input;
  const schedule: PendingPublicationSchedule = {
    entryId,
    scheduleId,
    version,
    requestedAt,
    createdAt: now,
    updatedAt: now,
    schedulerId: command.actorId,
    command: {
      operation: command.operation,
      actorId: command.actorId,
      requestKey: command.requestKey,
      inputDigest: command.inputDigest,
    },
    state: "pending",
    attempts: 0,
    leaseGeneration: 0,
    leaseUntil: null,
    processAt: requestedAt,
    notifyAt: requestedAt,
    completedAt: null,
    revision: null,
    targetVersion: null,
    reason: null,
  };
  if (
    !isPublicationSchedule(schedule) ||
    (expectedVersion !== null && !present(expectedVersion)) ||
    expectedVersion === version
  )
    throw new TypeError("Invalid publication appointment");
  return schedule;
}

export function scheduleCandidateLimit(now: number, limit: number): number {
  if (!natural(now) || !natural(limit) || limit === 0)
    throw new RangeError("Invalid schedule discovery bounds");
  return Math.min(limit, MAX_PAGE_SIZE);
}
