import type { Actor, BackupStatus } from "@lacecms/domain";
import type { BackupCoordinator, BackupRequest, BackupRequestResult } from "../ports/backup.js";
import { requireSessionActor } from "../shared/permissions.js";

export class BackupUseCases {
  public constructor(private readonly coordinator?: BackupCoordinator) {}

  public async status(actor: Actor): Promise<BackupStatus> {
    requireSessionActor(actor, "settings:manage");
    return this.coordinator
      ? this.coordinator.status()
      : { availability: "disabled", canStart: false, latestRun: null };
  }

  public async request(
    actor: Actor,
    idempotencyKey: string,
    input: Pick<BackupRequest, "expectedLatestRunId">,
  ): Promise<BackupRequestResult> {
    requireSessionActor(actor, "settings:manage");
    return this.coordinator
      ? this.coordinator.request({ ...input, actorId: actor.id, idempotencyKey })
      : { kind: "rejected", code: "BACKUP_UNAVAILABLE" };
  }
}
