import type { ConfirmTrashGroup, TrashGroupAccess, TrashGroupAction } from "@lacecms/application";
import { sha256CanonicalJson, MAX_PUBLICATION_SELECTION } from "@lacecms/content";
import type { Permission } from "@lacecms/domain";
import { trashActorAuthority } from "../shared/entry-membership.js";

export const maxTrashSelection = MAX_PUBLICATION_SELECTION;
export const trashGroupRetentionMs = 7 * 86_400_000;

export function trashGroupPermissions(action: TrashGroupAction, published = false): Permission[] {
  if (action === "purge" || action === "empty") return ["content:purge"];
  return action === "move" && published ? ["content:write", "content:publish"] : ["content:write"];
}

export function trashActionAuthority(
  access: TrashGroupAccess,
  action: TrashGroupAction,
  published = false,
) {
  if (!access.allowedActions.includes(action) || (published && !access.canMovePublished))
    return { sql: "0", params: [] };
  return trashActorAuthority(access.actorId, trashGroupPermissions(action, published));
}

/** The prefix preserves the review's publish requirement after its evidence is unpinned. */
export const publicationFingerprintPrefix = "published:";

export function liveTrashGroup(now: number) {
  return { sql: "(closed_at is null or closed_at>?)", params: [now - trashGroupRetentionMs] };
}

export function visibleTrashGroup(access: TrashGroupAccess, now: number) {
  const write = trashActionAuthority(access, "move");
  const publish = trashActionAuthority(access, "move", true);
  const restore = trashActionAuthority(access, "restore");
  const purge = trashActionAuthority(access, "purge");
  const empty = trashActionAuthority(access, "empty");
  const live = liveTrashGroup(now);
  return {
    sql: `actor_id=? and ${live.sql} and case action
      when 'move' then case when fingerprint glob '${publicationFingerprintPrefix}*'
        then (${publish.sql}) else (${write.sql}) end
      when 'restore' then (${restore.sql})
      when 'purge' then (${purge.sql})
      when 'empty' then (${empty.sql}) else 0 end`,
    params: [
      access.actorId,
      ...live.params,
      ...publish.params,
      ...write.params,
      ...restore.params,
      ...purge.params,
      ...empty.params,
    ],
  };
}

export const validTrashRequestKey = (key: string) =>
  typeof key === "string" && /^[!-~]{1,255}$/u.test(key);

export const validTrashIdentity = (id: string) =>
  typeof id === "string" && id.length > 0 && id.length <= 255;

export async function trashConfirmationDigest(input: ConfirmTrashGroup) {
  const { acknowledgments = [], confirmation, confirmed, requestKey, reviewId } = input;
  if (
    !validTrashRequestKey(requestKey) ||
    !validTrashIdentity(reviewId) ||
    confirmed !== true ||
    (confirmation !== undefined && confirmation !== "DELETE") ||
    !Array.isArray(acknowledgments) ||
    acknowledgments.length > maxTrashSelection
  )
    return null;

  const seen = new Set<string>();
  const consent = [];
  for (const ack of acknowledgments as NonNullable<ConfirmTrashGroup["acknowledgments"]>) {
    if (!ack || !validTrashIdentity(ack.entryId) || seen.has(ack.entryId)) return null;
    seen.add(ack.entryId);
    const draft = ack.draftReferences;
    const links = ack.publishedLinks;
    if (
      (!draft && !links) ||
      (draft !== undefined &&
        (draft?.acknowledgeDraftReferences !== true ||
          typeof draft.receipt !== "string" ||
          draft.receipt.length > 4096)) ||
      (links !== undefined &&
        (links?.acknowledgePublishedLinks !== true ||
          typeof links.receipt !== "string" ||
          links.receipt.length > 4096))
    )
      return null;
    consent.push([ack.entryId, draft?.receipt ?? null, links?.receipt ?? null] as const);
  }
  consent.sort(([a], [b]) => (a < b ? -1 : a === b ? 0 : 1));
  return sha256CanonicalJson([reviewId, confirmation ?? null, consent]);
}
