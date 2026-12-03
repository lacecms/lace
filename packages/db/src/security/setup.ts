import { HAS_SIGN_IN_PASSWORD_SQL } from "./rows.js";

export const OPEN_SETUP_SQL =
  "exists (select 1 from installation_state where singleton_key = 1 and setup_completed_at is null and setup_admin_user_id is null)";

export const INCONSISTENT_SETUP_STATE_SQL =
  "select 1 from installation_state where singleton_key = 1 and (setup_completed_at is null) <> (setup_admin_user_id is null)";

export const EMPTY_SETUP_SQL = "not exists (select 1 from user)";

export const CLAIM_SETUP_TOKEN_SQL = `
  update setup_tokens
  set claimed_email_hash = coalesce(claimed_email_hash, ?), claimed_at = coalesce(claimed_at, ?)
  where token_hash = ? and expires_at > ? and consumed_at is null
    and (claimed_email_hash is null or claimed_email_hash = ?)
    and ${OPEN_SETUP_SQL} and ${EMPTY_SETUP_SQL}`;

export const LIVE_SETUP_CLAIM_SQL = `
  exists (select 1 from setup_tokens where token_hash = ?
    and claimed_email_hash = ? and expires_at > ? and consumed_at is null)`;

// Legacy claims can only be read here. Issuing a token after an account exists
// cannot make it eligible to complete that account on a later retry.
export const LEGACY_SETUP_USER_SQL = `
  select user.id, credential.password from user
  join account credential on credential.user_id = user.id
    and credential.account_id = user.id and credential.provider_id = 'credential'
  join setup_tokens claim on claim.token_hash = ?
  where claim.claimed_email_hash = ? and claim.expires_at > ? and claim.consumed_at is null
    and user.email = ? and user.role = 'admin' and user.disabled = 0 and credential.password <> ''
    and not exists (select 1 from user other where other.id <> user.id)
    and not exists (
      select 1 from setup_tokens other where other.token_hash <> claim.token_hash
        and other.claimed_email_hash = claim.claimed_email_hash and other.consumed_at is null
    )`;

export interface LegacySetupUser {
  readonly id: string;
  readonly password: string;
}

// Validate the full write while it can still roll back, including trigger
// output and token consumption (which can affect any number of rows).
export const COMMITTED_SETUP_USER_SQL = `
  select user.id, user.email, user.role, user.disabled from user
  join installation_state on singleton_key = 1 and setup_admin_user_id = user.id
  join content_actor_profiles on actor_id = user.id and display_name = user.name
    and content_actor_profiles.role = user.role
  where user.id = ? and setup_completed_at = ? and user.role = 'admin' and user.disabled = 0
    and ${HAS_SIGN_IN_PASSWORD_SQL}
    and exists (select 1 from setup_tokens where token_hash = ? and consumed_at = ?)
    and not exists (select 1 from setup_tokens where consumed_at is null)`;
