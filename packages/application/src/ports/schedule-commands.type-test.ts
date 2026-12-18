import type {
  PendingPublicationSchedule,
  ScheduleLease,
  ScheduleProcessingPort,
  ScheduleManagementPort,
  ScheduleCandidateFailure,
} from "../index.js";
type Assert<T extends true> = T;
export type NeedsLease = Assert<PendingPublicationSchedule extends ScheduleLease ? false : true>;
export type SeparateAuthority = Assert<
  Extract<keyof ScheduleProcessingPort, keyof ScheduleManagementPort> extends never ? true : false
>;
export type NoUncheckedSuccess = Assert<
  "published" extends ScheduleCandidateFailure ? false : true
>;
