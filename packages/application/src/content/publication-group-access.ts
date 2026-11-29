import type { Actor } from "@lacecms/domain";
import { MAX_PUBLICATION_SELECTION } from "@lacecms/content";
import type { PublicationGroupPort, PublicationSelection } from "../ports/publication-groups.js";
import { requireSessionActor } from "../shared/permissions.js";
import type { Clock } from "../ports/infrastructure.js";

/** Admission can be disabled independently of historical result reads. */
export type PublicationGroupAccess = Pick<PublicationGroupPort, "page"> &
  Partial<Pick<PublicationGroupPort, "admit">>;

export class PublicationGroupUseCases {
  public constructor(
    private readonly clock: Clock,
    private readonly groups?: PublicationGroupAccess,
  ) {}
  public config(actor: Actor) {
    requireSessionActor(actor, "content:publish");
    return {
      available: this.groups?.admit !== undefined,
      selectionLimit: MAX_PUBLICATION_SELECTION,
    };
  }
  public async submit(
    actor: Actor,
    modelKey: string,
    requestKey: string,
    selection: readonly PublicationSelection[],
    isCollection: boolean,
  ) {
    requireSessionActor(actor, "content:publish");
    if (!isCollection) return { kind: "invalid" } as const;
    if (!this.groups?.admit) return { kind: "unavailable" } as const;
    return this.groups.admit(
      { actorId: actor.id, modelKey, requestKey, selection },
      this.clock.now(),
    );
  }
  public async page(actor: Actor, modelKey: string, groupId: string, after: number, limit: number) {
    requireSessionActor(actor, "content:publish");
    return this.groups?.page(groupId, actor.id, modelKey, after, limit, this.clock.now()) ?? null;
  }
}
