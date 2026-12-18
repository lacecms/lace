import type { Actor } from "@lacecms/domain";
import type { Clock } from "../ports/infrastructure.js";
import type { ScheduleReaderPort, ScheduleListQuery } from "../ports/schedule-reads.js";
import { requireSessionActor } from "../shared/permissions.js";

export class PublicationScheduleReads {
  public constructor(
    private readonly reader: ScheduleReaderPort,
    private readonly clock: Clock,
    private readonly intakeEnabled: () => boolean,
  ) {}

  public availability() {
    return { now: this.clock.now(), intakeEnabled: this.intakeEnabled() };
  }

  public async entry(actor: Actor, entryId: string) {
    requireSessionActor(actor, "content:read");
    const schedule = await this.reader.readEntry(entryId);
    return schedule === "missing" ? null : { ...this.availability(), schedule };
  }

  public async list(actor: Actor, query: ScheduleListQuery) {
    requireSessionActor(actor, "content:read");
    const page = await this.reader.list(query);
    return { ...this.availability(), ...page };
  }
}
