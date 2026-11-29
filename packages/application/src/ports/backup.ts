import type { BackupStatus } from "@lacecms/domain";
export type { BackupRun, BackupStatus } from "@lacecms/domain";

export interface BackupRequest {
  readonly actorId: string;
  readonly expectedLatestRunId: string | null;
  readonly idempotencyKey: string;
}

export type BackupRequestError =
  | "BACKUP_UNAVAILABLE"
  | "BACKUP_BUSY"
  | "BACKUP_STATE_CHANGED"
  | "BACKUP_IDEMPOTENCY_CONFLICT";

export type BackupRequestResult =
  | { readonly kind: "accepted"; readonly receipt: { readonly runId: string } }
  | { readonly kind: "rejected"; readonly code: BackupRequestError };

export interface BackupCoordinator {
  status(): Promise<BackupStatus>;
  request(input: BackupRequest): Promise<BackupRequestResult>;
}
