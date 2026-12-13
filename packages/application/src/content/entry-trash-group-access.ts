import { hasPermission, unixMilliseconds, type Actor } from "@lacecms/domain";
import type { TrashGroupReadPort } from "../ports/entry-trash-groups.js";
import type {
  ConfirmTrashGroup,
  TrashGroupAccess,
  TrashGroupAction,
  TrashReviewPort,
  TrashReviewScope,
} from "../ports/entry-trash-reviews.js";
import type { Clock } from "../ports/infrastructure.js";
import type { CursorPageInput } from "../shared/pagination.js";
import {
  authorizeContentOperation,
  canContentOperation,
  type ContentOperation,
} from "./authority.js";

const groupOperations = {
  move: "moveToTrash",
  restore: "restoreTrashEntry",
  purge: "purgeTrashEntry",
  empty: "emptyTrash",
} as const satisfies Record<TrashGroupAction, ContentOperation>;

const reviewLifetimeMs = 15 * 60_000;

function groupScope(actor: Actor): TrashGroupAccess {
  // Confirm and status identify a group without naming its action.
  authorizeContentOperation(actor, "listTrash");
  return {
    actorId: actor.id,
    allowedActions: (Object.keys(groupOperations) as TrashGroupAction[]).filter((action) =>
      canContentOperation(actor, groupOperations[action]),
    ),
    canMovePublished: hasPermission(actor, "content:publish"),
  };
}

/** User-initiated group requests carry live, actor-bound access into persistence. */
export class EntryTrashGroupUseCases {
  public constructor(
    private readonly clock: Clock,
    private readonly groups: TrashReviewPort & TrashGroupReadPort,
    private readonly onAdmitted?: (groupId: string) => Promise<void>,
  ) {}

  public async review(actor: Actor, scope: TrashReviewScope) {
    authorizeContentOperation(actor, groupOperations[scope.action]);
    const access = groupScope(actor);
    const now = this.clock.now();
    return this.groups.reviewTrash(access, scope, {
      now,
      expiresAt: unixMilliseconds(now + reviewLifetimeMs),
    });
  }

  public async confirm(actor: Actor, input: ConfirmTrashGroup) {
    const access = groupScope(actor);
    const result = await this.groups.admitTrashGroup(access, input, this.clock.now());
    if (result.status === "accepted") await this.onAdmitted?.(result.groupId);
    return result;
  }

  public async recover(actor: Actor, requestKey: string) {
    const access = groupScope(actor);
    return this.groups.findTrashGroupByKey(access, requestKey, this.clock.now());
  }

  public async page(actor: Actor, groupId: string, page: CursorPageInput) {
    const access = groupScope(actor);
    return this.groups.readTrashGroup(access, groupId, page, this.clock.now());
  }
}
