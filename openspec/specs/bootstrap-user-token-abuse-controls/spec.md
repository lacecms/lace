# bootstrap-user-token-abuse-controls Specification

## Purpose
Defines the secure installation bootstrap and automation-credential controls
that let a single Lace deployment gain admins and build access without exposing
passwords, token secrets, or sensitive identifying data.

## Requirements

### Requirement: One-time bootstrap establishes the first administrator
The system SHALL mint a setup credential only while installation setup is
incomplete, with a bounded expiry and hash-only persistence. It SHALL accept
that credential, an email, and a password at the setup-admin endpoint, claim
the credential atomically for a one-way digest of the requested email before
creating the provider user, create the first user with the `admin` role, record
the setup administrator, and consume all outstanding setup credentials. A
retry with the same credential and email SHALL resume completion safely; an
expired, consumed, unknown, or differently claimed credential SHALL not create
or modify a user. The endpoint SHALL return `404` once setup is complete.

#### Scenario: Bootstrap is interrupted after a claim
- **WHEN** a valid setup credential is claimed for an email and completion is
  interrupted before setup is recorded as complete
- **THEN** a retry with that credential and email can complete the same
  first-admin setup without creating a competing administrator

#### Scenario: Another email attempts to take a claim
- **WHEN** an unconsumed setup credential is already claimed for one email
  digest and a request supplies the credential with another email
- **THEN** the request is rejected without creating or modifying a user

#### Scenario: Setup has completed
- **WHEN** installation state records a setup administrator
- **THEN** the setup-admin endpoint returns `404` and bootstrap credential
  minting refuses to create another credential

### Requirement: First-administrator setup has one installation-wide winner

On Node and Cloudflare, successful first setup SHALL make the enabled administrator, credential, recorded singleton owner and consumption of all outstanding setup tokens visible together. A failed or losing setup SHALL leave no new account, usable credential or actor projection. Claim validity, normalized email binding and incomplete installation state SHALL hold at the winning write. The public setup state and permanent post-completion `404` SHALL retain their existing contract.

#### Scenario: Overlapping valid setup requests

- **WHEN** two independent requests use distinct valid tokens and distinct emails on an incomplete installation
- **THEN** exactly one completes, only its credential permits sign-in, its user is the singleton owner, and both tokens are consumed
- **AND** the losing request receives the existing not-found outcome without a user, credential or attribution row for its email

#### Scenario: Duplicate or conflicting submission

- **WHEN** setup requests overlap with the same token and normalized email, the same token and different emails, or distinct tokens and the same email
- **THEN** at most one setup commits, an unsuccessful request cannot replace the winning credential, and after completion every repeat receives the existing 404

#### Scenario: Interruption before or after commit

- **WHEN** setup fails before the atomic writes commit
- **THEN** no new administrator can sign in, and a still-valid same-token/email retry can complete setup
- **WHEN** the commit succeeds but the HTTP response is lost
- **THEN** setup state reports complete after restart, retry returns 404, and the original winner can sign in

#### Scenario: An older installation has an interrupted setup

- **WHEN** an incomplete installation has a still-valid previously claimed token and its matching normalized email
- **THEN** retry can complete a claim-only setup or resume its unambiguous already-created administrator without replacing the existing password or creating a second account
- **AND** a conflicting claim cannot adopt that administrator or create another one

### Requirement: Administrators manage users without removing the final administrator
The system SHALL allow only an actor with `users:manage` to list users, create
a user with a selected valid role, disable a user, or change a user's role.
Disabled users SHALL not resolve to authenticated actors. The system SHALL
reject a disable or demotion that would remove the last enabled `admin` with
an established sign-in password, including concurrent competing requests, and
SHALL leave the protected administrator active with its role unchanged.

#### Scenario: An administrator changes a user role
- **WHEN** an authenticated administrator requests a valid role change for an
  active user and another enabled administrator with a password remains if needed
- **THEN** the user record has the requested valid role and subsequent sessions
  resolve with that role

#### Scenario: Final administrator is protected
- **WHEN** a request would disable or demote the only enabled administrator
  who has set a password
- **THEN** the request is rejected and that user remains active with the
  `admin` role

#### Scenario: A newly created administrator still needs a password
- **WHEN** the only administrator who can sign in attempts to disable or demote
  their own account while every other enabled administrator awaits a first password
- **THEN** the mutation fails with `LAST_ADMIN_PROTECTED`, and the other administrator can satisfy the guard after setting their password

#### Scenario: A non-administrator manages users
- **WHEN** an authenticated editor or viewer requests user list or mutation
- **THEN** the request receives the standard authorization denial and performs
  no user read or mutation

### Requirement: Administrators can create an active account before first sign-in
The system SHALL let an authorized administrator create an enabled account with
a required email address and a selected role of `admin`, `editor` or `viewer`.
It SHALL trim and lowercase the address, validate it using the shared account
email rules, and reject a conflict with an existing account, including a
disabled account, or an unaccepted, unrevoked and unexpired invitation for
that normalized address. Creation SHALL leave existing invitations unchanged.

On Node and Cloudflare, the system SHALL atomically store the enabled user,
the credential record awaiting its first password, and an initial password-reset
token verifier attributed to the acting administrator. Creation SHALL issue no
session and establish no mailbox verification. The user SHALL appear as
Active immediately. Password sign-in SHALL require the user to set their own
password through the existing password-reset confirmation flow. The initial
link SHALL follow the existing reset lifecycle, including the one-hour expiry,
single use and supersession by a newer reset. An administrator SHALL be able to
issue a fresh link with **Send password reset**.

#### Scenario: An administrator creates an account before the recipient acts
- **WHEN** an authorized administrator creates `New@Example.com` as an editor
- **THEN** Users lists one enabled editor at `new@example.com` before any link is opened, no session exists for the new user, and password sign-in succeeds only after the recipient sets a password

#### Scenario: An account or an unexpired invitation owns the address
- **WHEN** direct creation is requested for an address used by an active or disabled account or an unexpired pending invitation
- **THEN** the request returns a conflict and creates no new account, credential, reset token or email

#### Scenario: An invitation has expired or was revoked
- **WHEN** direct creation is requested for an address with only expired or revoked invitations and no account
- **THEN** creation succeeds and the old tokens stay unusable

#### Scenario: Creation races a competing account operation
- **WHEN** two direct creates or a direct create and an invitation create, resend or acceptance compete for the same normalized address
- **THEN** no execution leaves a directly created account and a competing active invitation, at most one account and one credential exist, and a refused direct create sends no email

#### Scenario: A write fails during creation
- **WHEN** storing the credential or token verifier fails
- **THEN** account creation rolls back and no access email is attempted

#### Scenario: The first link expires or is replaced
- **WHEN** the first link expires, or an administrator issues a newer reset for the enabled account
- **THEN** the old link fails through the existing invalid-reset outcome, the account remains enabled, and the recipient can set their password through a valid replacement link

### Requirement: Direct creation hands off first access through the configured email provider
After the account write commits, the system SHALL use the existing email
capability to send the new user an access notification containing the
installation URL, role, first-password link and expiry. The system SHALL
derive the link from the configured public base URL and place the token in
the fragment of `/admin/reset-password`. The creation result SHALL report
the closed delivery outcome. If no provider is configured or delivery fails,
it SHALL disclose the private first-password link once to the acting
administrator. A `sent` result SHALL omit the link. Delivery outcomes SHALL
leave the account enabled. Later reads, logs and error responses SHALL omit
the link and all credential material.

#### Scenario: The configured provider accepts the email
- **WHEN** a user is created and the configured provider accepts the access notification
- **THEN** the email contains the first-password link and the successful creation response reports `sent` with no link

#### Scenario: Delivery is absent or unavailable
- **WHEN** a user is created with provider `none` or the provider rejects, times out or fails
- **THEN** creation succeeds, reports the corresponding closed failure reason and returns a first-password link that the administrator can pass privately to the user

### Requirement: Build credentials remain narrowly scoped and revocable
The system SHALL issue an opaque randomly generated build credential with only
the `content:build:read` capability, display its plaintext value exactly once,
and persist only a non-reversible verifier, display prefix, metadata, and
lifecycle timestamps. It SHALL compare presented credentials without
secret-dependent timing, reject an expired-or-revoked credential, and update
`last_used_at` only after successful authorization for a build export or published-media thumbnail.
Browser sessions and credentials with any other capability SHALL not
authenticate either operation through this mechanism.

#### Scenario: Build credential is issued
- **WHEN** an authorized administrator creates a build credential
- **THEN** the response is the only time its plaintext value is returned and
  all later token listings expose only metadata and its display prefix

#### Scenario: Revoked credential is presented
- **WHEN** a caller presents a formerly valid credential after it is revoked
- **THEN** build export is denied and its `last_used_at` value is not advanced

#### Scenario: Valid credential reads an export
- **WHEN** a caller presents a valid active build credential to build export
- **THEN** the endpoint returns only published build data and records its use

### Requirement: Sensitive operations use portable fixed-window controls
The system SHALL apply fixed-window limits before authentication, setup,
token-management, and upload operations. It SHALL count successful and failed
requests, persist only an HMAC projection of operation plus the applicable
actor, email, or client-IP subject, and return `429` with a `Retry-After`
value when a window is exhausted. Default maximums SHALL be 10 sensitive auth
attempts per 15 minutes, 5 setup attempts per hour, 20 token-management
attempts per hour per administrator, and 30 upload attempts per minute per
actor; deployments MAY lower, but SHALL NOT raise, these limits.

#### Scenario: Setup limit is exhausted
- **WHEN** one setup subject makes more than five setup attempts in an hour
- **THEN** the sixth request is rejected before bootstrap work with `429` and
  a `Retry-After` value for the current window

#### Scenario: Subjects cannot be recovered from stored buckets
- **WHEN** a persisted rate-limit bucket is inspected
- **THEN** it contains no raw email address or client IP and cannot identify a
  subject without the configured HMAC secret

### Requirement: Cookie-authenticated management mutations enforce trusted origins
Before resolving a session actor for an unsafe HTTP method, the shared auth boundary SHALL deny an explicit untrusted, opaque or malformed Origin and origin-less browser requests marked cross-site by Fetch Metadata. Provider and Lace mutations SHALL use the same configured trusted-origin policy: canonical origin in production, with the existing development-only localhost/127.0.0.1 alias at the same scheme and port. Ordinary origin-less non-browser requests and safe reads SHALL preserve their existing contracts. Denial SHALL use sanitized existing authorization errors and SHALL NOT create or change users, content, tokens or media. Existing role, session, cookie, setup and provider CSRF rules SHALL remain in force.

#### Scenario: A foreign origin submits a valid administrator cookie
- **WHEN** a foreign-origin request attempts a Lace management mutation with a valid administrator cookie
- **THEN** it is denied before protected work, and persisted protected state remains unchanged on Node and Worker

#### Scenario: An operator submits a non-browser request without Origin
- **WHEN** a valid authenticated operator request has no Origin or cross-site Fetch Metadata
- **THEN** its original role and session authorization rules apply

### Requirement: Rate-limit subjects come from a trusted runtime boundary
Node SHALL derive client identity from the transport peer by default, ignoring caller-supplied forwarding headers. A configured trusted proxy policy SHALL accept forwarded identity only from an allowed immediate peer and resolve a validated chain from the trusted end. A malformed or untrusted chain SHALL fall back to the transport peer when available. Cloudflare SHALL use the validated platform-supplied address from its trusted ingress. A request that bypasses that ingress SHALL have no trusted Cloudflare identity.

Both runtimes SHALL retain the resolved identity for the lifetime of the request. The identity SHALL survive body validation and buffering, including when the downstream request object is replaced. Lace client-scoped rate limits and Better Auth sign-in protection SHALL use the same retained identity. Concurrent requests SHALL retain independent identities. When trustworthy identity is unavailable, both protections SHALL use the shared conservative `0.0.0.0` fallback. Caller-provided address headers, including the internal provider IP header, SHALL NOT supply a replacement.

Configuration failures SHALL identify setting names without values. Raw identities SHALL NOT enter logs or Lace's persisted buckets. Authenticated upload and token-management limits SHALL use the validated actor identity, and caller headers SHALL NOT bypass those limits. Existing default limits, HMAC persistence, denied-request behavior and authorization requirements SHALL remain in force.

#### Scenario: A direct caller changes forwarding headers
- **WHEN** one direct Node client exhausts authentication attempts and changes X-Forwarded-For or a provider IP header
- **THEN** the same subject remains limited with 429 and Retry-After

#### Scenario: Two clients use a trusted proxy
- **WHEN** a configured proxy supplies valid distinct client chains for two clients
- **THEN** both authentication limiters distinguish the clients and forged values prepended by either client do not bypass their own limit

#### Scenario: Invalid proxy metadata is discarded
- **WHEN** Node receives a malformed forwarded chain from a configured proxy
- **THEN** both protections use the trusted immediate transport peer

#### Scenario: Two trusted clients send buffered requests
- **WHEN** two distinct trusted clients on either runtime interleave streamed sign-in requests whose bodies are buffered and whose request objects are replaced
- **THEN** each request retains its ingress identity for both protections, exhausting one client's budget leaves the other client's budget available, and downstream sign-in receives the original submitted body

#### Scenario: A trusted client alternates body framing
- **WHEN** a trusted client on either runtime alternates ordinary and buffered streamed requests to a client-scoped operation
- **THEN** the same client budget counts both forms and the existing response and retry contract applies when the budget is exhausted

#### Scenario: Caller headers reach the Worker
- **WHEN** the trusted Worker ingress supplies a valid address and a caller supplies separate forwarding or provider IP headers
- **THEN** buffering the body leaves both protections using the validated platform address

#### Scenario: Actors share a proxy
- **WHEN** two authenticated actors upload or manage tokens through the same proxy
- **THEN** their permitted operations count against separate actor limits and changing request IP headers does not reset either limit

#### Scenario: Client identity is unavailable
- **WHEN** Node lacks a trustworthy transport identity or the Worker has no valid platform identity, including when the application is invoked directly
- **THEN** both protections use the same conservative fallback across ordinary and streamed requests, regardless of caller-supplied address headers

#### Scenario: A stream exceeds the configured body limit
- **WHEN** a streamed sign-in or setup body exceeds the configured JSON limit
- **THEN** the existing 413 response is returned before the sign-in provider or setup mutation runs

### Requirement: Import credentials are short-lived, attributable and revocable
An actor with `settings:manage` SHALL be able to issue an import credential
with a name of 1 to 120 characters, a required lifetime of 1 to 7 whole days
and an optional publish permission. The credential SHALL be an opaque value of
32 cryptographically random bytes encoded as base64url, returned in plaintext
exactly once; the system SHALL persist only its SHA-256 verifier, a display
prefix, its capabilities, its creating user, its creation and expiry times and
its use and revocation times. Its capabilities SHALL be `content:import`, plus
`content:publish` only when publishing was requested and the creating actor
currently holds `content:publish`; a publish request by an actor without it
SHALL fail with the shared authorization denial and issue nothing. Verification
SHALL compare without secret-dependent timing and SHALL refuse a credential
that is unknown, revoked, expired at the request time or not an import
credential. Revocation SHALL be idempotent and SHALL keep the record listed as
revoked. Successful use SHALL record `last_used_at`, written at most once per
minute per credential. Issuance and revocation SHALL count against the
existing token-management limit of 20 per hour per administrator.

#### Scenario: Administrator issues a publishing import credential
- **WHEN** an administrator issues an import credential named `Framer` for 7 days with publishing
- **THEN** the response contains the plaintext once, the capabilities `content:import` and `content:publish`, the administrator as creator and an expiry 7 days after creation, and later listings contain only metadata and the prefix

#### Scenario: Lifetime outside the bounds is refused
- **WHEN** an administrator requests a lifetime of 0 or 8 days, or omits it
- **THEN** the request fails validation and no credential is stored

#### Scenario: Expired credential is presented
- **WHEN** a caller presents an import credential one millisecond after its expiry
- **THEN** authentication fails and `last_used_at` is unchanged

#### Scenario: Revoked credential is presented
- **WHEN** an administrator revokes an import credential and a caller then presents it
- **THEN** authentication fails, and revoking it again returns the same revoked record

### Requirement: Account security events revoke the creator's import credentials
Disabling a user, confirming a password reset for a user, an administrator
ending all of a user's sessions, and a password change that ends the user's
other sessions SHALL revoke every unrevoked import credential that user
created, in the same operation as the session changes. Re-enabling the user
SHALL NOT restore a revoked credential. An ordinary sign-out, a role change and
another user's events SHALL NOT revoke it. The behavior SHALL be identical on
Node and D1.

#### Scenario: Disabled creator
- **WHEN** an administrator disables a user who created two active import credentials
- **THEN** both are revoked with the disable, and they stay revoked after the user is re-enabled

#### Scenario: Ordinary sign-out keeps credentials
- **WHEN** the creator signs out of the browser
- **THEN** their import credentials still authenticate until expiry or revocation

### Requirement: Build export accepts only build credentials
Build export SHALL authenticate only an unrevoked credential whose
capabilities are exactly `content:build:read`. An import credential, an MCP
access token and a browser session SHALL NOT authenticate build export, and a
refused credential's `last_used_at` SHALL NOT advance. Listing, issuing and
revoking build credentials SHALL ignore import credentials, so the build-token
list and the active build-token count never include them.

#### Scenario: Import credential at build export
- **WHEN** a caller presents a valid import credential to the build export
- **THEN** the request is denied and the credential's `last_used_at` is unchanged

#### Scenario: Build-token routes ignore import credentials
- **WHEN** an administrator lists build credentials while an import credential exists, or revokes it through the build-credential route
- **THEN** the list omits it and the build-credential revocation returns not found
