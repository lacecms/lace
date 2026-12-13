/** Active content predicate for a trusted SQL alias of content_entries. */
export function activeEntrySql(entry = "content_entries"): string {
  return `${entry}.deleted_at is null`;
}

/** Retained membership predicate for a trusted SQL alias of content_entries. */
export function retainedEntrySql(entry = "content_entries"): string {
  return `${entry}.deleted_at is not null`;
}
import { defaultRolePermissions } from "@lacecms/domain";
import type { Actor, Permission } from "@lacecms/domain";

/** Recheck the session actor's live account and permissions inside the write. */
export function trashSessionAuthority(actor: Actor, permissions: readonly Permission[]) {
  if (actor.authority !== undefined) return { sql: "0", params: [] };
  const allowedRoles = Object.entries(defaultRolePermissions)
    .filter(([, grants]) => permissions.every((permission) => grants.includes(permission)))
    .map(([role]) => role);
  return {
    sql: `exists(select 1 from user where id=? and disabled=0 and role in (select value from json_each(?)))`,
    params: [actor.id, JSON.stringify(allowedRoles)],
  };
}
