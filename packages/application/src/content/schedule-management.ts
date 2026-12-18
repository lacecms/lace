import { sha256CanonicalJson } from "@lacecms/content";
import { contentEntryId, type Actor } from "@lacecms/domain";
import type { ScheduleManagementPort, ScheduleDecision } from "../ports/schedule-commands.js";
import type {
  PublicationSchedule,
  ScheduleCommandIdentity,
} from "../ports/publication-schedules.js";
import type { Clock, IdGenerator } from "../ports/infrastructure.js";
import { requireSessionActor } from "../shared/permissions.js";
import type { ContentUseCases } from "./use-cases.js";

export type ManageAppointment = {
  readonly entryId: string;
  readonly requestKey: string;
} & (
  | {
      readonly operation: "schedule";
      readonly expectedVersion: string | null;
      readonly revision: number;
      readonly requestedAt: number;
      readonly acknowledgeLatest: boolean;
    }
  | { readonly operation: "cancel"; readonly expectedVersion: string }
);

export function scheduleReplay(
  current: PublicationSchedule | null,
  command: ScheduleCommandIdentity,
): ScheduleDecision | undefined {
  const prior = current?.command;
  if (
    !current ||
    !prior ||
    prior.actorId !== command.actorId ||
    prior.requestKey !== command.requestKey
  )
    return;
  return prior.operation === command.operation && prior.inputDigest === command.inputDigest
    ? { kind: "accepted", schedule: current }
    : { kind: "conflict" };
}

function valid(input: ManageAppointment) {
  if (
    typeof input.entryId !== "string" ||
    !input.entryId.trim() ||
    typeof input.requestKey !== "string" ||
    !/^[!-~]{1,255}$/u.test(input.requestKey) ||
    (input.expectedVersion !== null &&
      (typeof input.expectedVersion !== "string" || !input.expectedVersion.trim()))
  )
    return false;
  if (input.operation === "cancel") return input.expectedVersion !== null;
  return (
    input.operation === "schedule" &&
    Number.isSafeInteger(input.revision) &&
    input.revision > 0 &&
    Number.isSafeInteger(input.requestedAt) &&
    input.requestedAt >= 0 &&
    typeof input.acknowledgeLatest === "boolean"
  );
}

export class PublicationScheduleUseCases {
  public constructor(
    private readonly schedules: ScheduleManagementPort,
    private readonly content: Pick<ContentUseCases, "prepareScheduledPublication">,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly intakeEnabled: () => boolean = () => false,
  ) {}

  public async manage(actor: Actor, input: ManageAppointment): Promise<ScheduleDecision> {
    requireSessionActor(actor, "content:publish");
    const invalid = { kind: "invalid", reason: "input" } as const;
    if (!valid(input)) return invalid;
    const { entryId, requestKey, expectedVersion, operation } = input;
    const inputDigest = await sha256CanonicalJson([
      operation,
      entryId,
      actor.id,
      expectedVersion,
      ...(input.operation === "schedule"
        ? [input.revision, input.requestedAt, input.acknowledgeLatest]
        : []),
    ]);
    const command = { actorId: actor.id, requestKey, inputDigest, operation };
    const current = await this.schedules.inspect(entryId, actor.id);
    if (typeof current === "string") return { kind: current };
    const replay = scheduleReplay(current, command);
    if (replay) return replay;
    if ((current?.version ?? null) !== expectedVersion) return { kind: "conflict" };
    if (input.operation === "cancel") {
      if (current?.state !== "pending") return { kind: "conflict" };
      return this.schedules.cancel({
        entryId,
        expectedVersion: input.expectedVersion,
        now: this.clock.now(),
        version: this.ids.next(),
        command: { ...command, operation: "cancel" },
      });
    }
    if (!this.intakeEnabled()) return { kind: "unavailable" };
    if (!input.acknowledgeLatest || input.requestedAt <= this.clock.now()) return invalid;
    const candidate = await this.content.prepareScheduledPublication(
      actor,
      contentEntryId(entryId),
      input.revision,
    );
    if (candidate.kind === "conflict") return { kind: "conflict" };
    if (candidate.kind === "invalid") return { kind: "invalid", reason: candidate.reason };
    const now = this.clock.now();
    if (input.requestedAt <= now) return invalid;
    if (!this.intakeEnabled()) return { kind: "unavailable" };
    return this.schedules.admit(
      {
        entryId,
        expectedVersion,
        now,
        requestedAt: input.requestedAt,
        scheduleId: this.ids.next(),
        version: this.ids.next(),
        command: { ...command, operation: "schedule" },
      },
      candidate.prepared,
    );
  }
}
