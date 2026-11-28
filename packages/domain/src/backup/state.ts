export const backupFailureReasons = [
  "preflight_failed",
  "writer_drain_failed",
  "capture_failed",
  "interrupted",
  "service_resume_failed",
] as const;

export type BackupFailureReason = (typeof backupFailureReasons)[number];

interface AcceptedBackup {
  readonly id: string;
  readonly acceptedAt: number;
}

interface StartedBackup extends AcceptedBackup {
  readonly startedAt: number;
}

export type BackupRun =
  | (AcceptedBackup & { readonly phase: "queued" })
  | (StartedBackup & { readonly phase: "preparing" | "capturing" })
  | (StartedBackup & {
      readonly phase: "resuming";
      readonly capturedAt?: number;
      readonly reason?: BackupFailureReason;
    })
  | (StartedBackup & {
      readonly phase: "succeeded";
      readonly capturedAt: number;
      readonly finishedAt: number;
    })
  | (StartedBackup & {
      readonly phase: "failed";
      readonly capturedAt?: number;
      readonly finishedAt: number;
      readonly reason: BackupFailureReason;
      readonly recoveryRequired: boolean;
    });

export type BackupStatus =
  | { readonly availability: "disabled"; readonly canStart: false; readonly latestRun: null }
  | {
      readonly availability: "unavailable";
      readonly canStart: false;
      readonly latestRun: BackupRun | null;
    }
  | {
      readonly availability: "ready";
      readonly canStart: boolean;
      readonly latestRun: BackupRun | null;
    };
