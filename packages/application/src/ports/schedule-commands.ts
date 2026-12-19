import type { Clock } from "./infrastructure.js";
import type { PreparedPublication } from "./publication-groups.js";
import type {
  PendingPublicationSchedule,
  PublicationSchedule,
  ScheduleCommandIdentity,
  StorePublicationSchedule,
} from "./publication-schedules.js";

export interface ScheduleObservation {
  readonly draftId: string;
  readonly revision: number;
  readonly modelKey: string;
  readonly structureHash: string;
  readonly projectionHash: string;
}

export type ScheduleCandidateFailure =
  | "invalid_draft"
  | "route_conflict"
  | "dependency_unavailable";

export type ScheduleCandidate = {
  readonly observed: ScheduleObservation;
} & (
  | { readonly kind: "ready"; readonly prepared: PreparedPublication }
  | { readonly kind: "invalid"; readonly reason: ScheduleCandidateFailure }
  | { readonly kind: "conflict" }
);

export type ScheduleDecision =
  | { readonly kind: "accepted"; readonly schedule: PublicationSchedule }
  | { readonly kind: "invalid"; readonly reason: "input" | ScheduleCandidateFailure }
  | { readonly kind: "missing" | "conflict" | "forbidden" | "unavailable" };

export interface CancelAppointment {
  readonly entryId: string;
  readonly expectedVersion: string;
  readonly version: string;
  readonly now: number;
  readonly command: ScheduleCommandIdentity & { readonly operation: "cancel" };
}

export interface ScheduleManagementPort {
  inspect(
    entryId: string,
    actorId: string,
  ): Promise<"missing" | "forbidden" | PublicationSchedule | null>;
  admit(input: StorePublicationSchedule, prepared: PreparedPublication): Promise<ScheduleDecision>;
  cancel(input: CancelAppointment): Promise<ScheduleDecision>;
}

export type ScheduleLease = PendingPublicationSchedule & { readonly leaseUntil: number };
export type ScheduleProgress = PublicationSchedule["state"] | "skipped";

export type ScheduleExecutionSummary = Pick<
  PublicationSchedule,
  | "scheduleId"
  | "requestedAt"
  | "state"
  | "completedAt"
  | "attempts"
  | "processAt"
  | "reason"
  | "targetVersion"
>;
export interface ScheduleExecutionSummaryPort {
  summary(scheduleId: string): Promise<ScheduleExecutionSummary | null>;
}

export interface ScheduleProcessingPort {
  claim(scheduleId: string, now: number): Promise<ScheduleLease | null>;
  recover(scheduleId: string, now: number): Promise<ScheduleProgress>;
  settle(
    lease: ScheduleLease,
    observed: ScheduleObservation,
    reason: ScheduleCandidateFailure | null,
    clock: Clock,
  ): Promise<ScheduleProgress>;
  retry(lease: ScheduleLease, now: number): Promise<ScheduleProgress>;
  publish(
    lease: ScheduleLease,
    prepared: PreparedPublication,
    clock: Clock,
  ): Promise<ScheduleProgress>;
  load(entryId: string): Promise<PublicationSchedule | null>;
}
