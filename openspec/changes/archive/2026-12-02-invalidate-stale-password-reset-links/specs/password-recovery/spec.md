## ADDED Requirements

### Requirement: Account security events permanently invalidate outstanding resets

On Node and Cloudflare a successful authenticated password change or account disable SHALL atomically invalidate every outstanding password-reset link of that user, irrespective of issuer, issuance before an upgrade, or the choice to sign out other sessions. Reactivation SHALL never restore a pre-suspension link. Confirmation of an invalidated link SHALL return the existing `410 RESET_INVALID` response without changing credentials, sessions or grants.

#### Scenario: User changes password with outstanding recovery

- **WHEN** a user changes their password with an unused public or administrator-issued reset, with either setting for signing out other sessions
- **THEN** confirming that link fails, the new password still works, the current session is usable, and the session list and revoked-session count reflect only the requested session action

#### Scenario: Suspension and reactivation before expiry

- **WHEN** an administrator disables the owner of an unused reset or first-password link and re-enables that account before the hour expires
- **THEN** the old link is invalid both while disabled and after reactivation, and a newly issued link for the enabled account works once

#### Scenario: Mutation refused or unrelated user affected

- **WHEN** the password change fails credential verification, a disable is denied by authorization or the last-admin guard, or another user's account is changed
- **THEN** the target of the refused operation and every unrelated account retain their otherwise valid links and sessions

#### Scenario: Confirmation overlaps the account event

- **WHEN** confirmation of an outstanding link races with a password change or disable
- **THEN** committed effects match one serial order, with invalid confirmation after the event, and a password change verified against a credential superseded by confirmation cannot succeed
- **AND** an enabled account can still use a fresh link issued after its last invalidating event
