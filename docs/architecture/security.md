# Authentication and authorization

Part of the [Lace architecture](README.md).

## 14. Authentication and authorization

Better Auth provides sign-in, sessions, account records and password hashing
([ADR 0025](../adr/0025-better-auth-role-permissions.md)). Its Drizzle SQLite schema is managed alongside the application
schema. Invitations, password resets and account self-service are Lace routes
over the same tables. Domain and application code receive an `Actor` value
from the auth adapter and never import Better Auth session types. The security
tables appear in the [data model](data-model.md) table diagram (§9.10).

Security persistence owns `content_actor_profiles`. A forward migration
backfills existing accounts and installs triggers that maintain the projection
atomically when an account is created, its ID, name or role changes, or it is
deleted. Disabling an account retains its attribution. Authorization and actor
resolution continue to use current security state and permissions. The
projection supplies only display names and audit roles to content and media.

### Roles and permissions

Roles are global to the installation. The role is a validated field on the
Better Auth user record and defaults to `viewer`. Authorization is
permission-based internally over the roles `admin`, `editor` and `viewer`:

| Permission | Admin | Editor | Viewer |
| --- | ---: | ---: | ---: |
| `content:read` | yes | yes | yes |
| `content:write`, `media:write` | yes | yes | no |
| `content:publish`, `content:purge`, `users:manage`, `settings:manage` | yes | no | no |

Application use cases check permissions and account ownership before reads,
writes, or email delivery. User and invitation administration, settings,
token management, account self-service, and site-build administration require
a browser session. Those use cases refuse delegated actors, even when the
underlying user is an administrator. Public setup, invitation inspection and
acceptance, and password recovery use their own credential lifecycles. The
HTTP adapter applies route credential and
rate-limit policy, resolves the actor and current session, validates requests,
and maps use-case outcomes to the REST contract.

`users:manage` authorizes user and invitation administration. `settings:manage`
authorizes settings, build and import token administration, and manual build
requests and retries. A signed-in user with `content:read` can read the
configured build site and build history.

Publication schedules require a current browser session. `content:read`
allows entry and site-wide reads. `content:publish` allows scheduling,
replacement and cancellation regardless of the previous scheduler. Writes
retain browser origin and CSRF checks. Check current authority before
replay. Import, build and MCP credentials grant no schedule access, even
when accompanied by a session cookie. Execution separately rechecks the
last scheduler's account under [§10](publication.md#one-time-scheduled-publication).

All user-initiated Trash operations require a browser session. `content:write`
allows writers to see Trash, move active collection drafts and restore any
retained draft. Moving a publication also requires `content:publish`.
`content:purge` authorizes manual permanent deletion, including review and
confirmation of selected or site-wide purges. Group results require the
submitting actor and current permission. Execution rechecks authority at
each transition. Internal maintenance may purge only due retained entries
under enabled policy. Delegated MCP, import and build credential allowlists
grant no Trash access.

An opted-in installation also uses `settings:manage` and a validated browser
session for managed backup requests and status. The status exposes phases and
safe diagnostics. The runner controls a fixed installation and destination.
On Compose the API only reaches its enqueue/status socket. On Cloudflare the
runner's dedicated service credential authorizes a bounded coordination
protocol outside the session flow. Capture credentials stay with the runner.
[ADR 0036](../adr/0036-managed-backup-coordination.md)

`GET /api/v1/admin/session` returns the permission list computed on the server
by `permissionsFor(role)`, the function that also backs `hasPermission`. The
admin decides every guard and affordance through one `can(session,
permission)` check over that list and uses the role only for presentation; a
repository test fails when admin source compares it with role names
([authentication-and-actor-boundary](../../openspec/specs/authentication-and-actor-boundary/spec.md),
[admin-application-shell](../../openspec/specs/admin-application-shell/spec.md)).

### Accounts and the first administrator

Public sign-up is disabled. After bootstrap, a browser-session administrator
with `users:manage` can invite someone or create an enabled account directly.
An invitation creates an account when the invitee accepts it. Direct creation
atomically stores the user, an email/password credential awaiting a password
and the first password-reset verifier. The recipient sets their own password
before signing in. An administrator awaiting a first password does not count
toward the last-administrator guard on disable and demotion.

The first administrator comes from a one-time setup token, so the flow is the
same against local Node and remote Cloudflare: `lace auth bootstrap` prints it
once and stores only its hash and expiry. `POST /api/v1/setup/admin` claims the
token atomically for a hash of the normalized email. After password hashing,
one guarded SQLite transaction or D1 batch writes the administrator and
credential, records the owner in `installation_state` and consumes all
outstanding setup tokens. Attribution is committed with the user. A retry
with the same token and email can resume, and the endpoint returns `404`
after completion. This protocol avoids assuming that Better Auth user
creation can join a D1 transaction
([ADR 0002](../adr/0002-d1-batches-and-node-transactions.md),
[bootstrap-user-token-abuse-controls](../../openspec/specs/bootstrap-user-token-abuse-controls/spec.md)).

### Credentials

- Setup and API tokens are 32 cryptographically random bytes encoded as
  base64url; invitation and reset tokens are also 32 random bytes. Lace stores
  only SHA-256 digests, which suffice because the tokens have high entropy,
  compares them in constant time and shows a plaintext token only once.
- Human passwords stay wholly inside Better Auth's password hashing; Lace
  security adapters call its `hashPassword`/`verifyPassword` so provider sign-in
  keeps working.
- `api_tokens` holds automation credentials apart from human users. Build and
  import tokens share it and every verifier filters by kind. A build token
  carries exactly `content:build:read` and authenticates only build
  export and published-media thumbnail reads. An import token carries
  `content:import`, optionally with `content:publish`
  ([ADR 0016](../adr/0016-import-credentials.md)).
- An import token lives 1 to 7 days and is issued with `settings:manage`;
  publication is granted only when the creator holds `content:publish`.
  `Authorization: Bearer` below `/api/v1/admin/` or `/api/v1/account/` is an
  import request: it never falls back to a session cookie, is accepted only on
  a literal route allowlist
  ([hono-app-factory](../../openspec/specs/hono-app-factory/spec.md)), and
  resolves the creator's current enabled account attenuated to content and
  media writing (plus publication). An explicit untrusted `Origin` is refused.
  The creator's account-security events revoke their import tokens, and
  re-enabling does not restore them.

The route's credential mode drives import eligibility and the REST challenge.
The import allowlist is derived from those declarations. Build export and
build thumbnails are registered only with a build-token verifier and
authenticate before content or storage reads and conditional responses.

### Invitations, resets and self-service

Invitations and password resets use Lace-owned tokens rather than the
provider's reset flow, so Node and D1 share one lifecycle and an administrator
can receive a link once when email is not delivered. Acceptance is atomic (one
`better-sqlite3` transaction on Node, one guarded D1 batch on Cloudflare), so
concurrent acceptances create exactly one account. Links carry the token in
the URL fragment (`/admin/accept-invite#token=…`, `/admin/reset-password#token=…`),
which keeps it out of server logs and `Referer`. A reset request never reveals
whether an account exists, and confirming a reset deletes every session of the
account. An authenticated password change or account disable invalidates
outstanding reset and first-password verifiers in the same write, independently
of session options. Reactivation never restores those verifiers. Users manage
their own name, password and sessions. Session lists never show tokens or IP
addresses. Disabling an account deletes its sessions and fails actor resolution
([account-invitations](../../openspec/specs/account-invitations/spec.md),
[password-recovery](../../openspec/specs/password-recovery/spec.md),
[account-self-service](../../openspec/specs/account-self-service/spec.md)).

### Provider route boundary

The auth boundary forwards only `POST /api/auth/sign-in/email`,
`POST /api/auth/sign-out` and `GET /api/auth/get-session` to Better Auth.
Every other `/api/auth/*` path returns `404` before the provider runs, so
provider routes cannot bypass Lace rules or reveal session tokens. Only an
enabled MCP adds a literal, tested OAuth method/path allowlist. Exposing any
other provider route is an explicit, tested change.

### MCP OAuth delegation

Browser REST actors require sessions, except the import token above. Only MCP
resolves resource-bound OAuth credentials, into the current persisted enabled
user and role attenuated by an immutable, provider-neutral permission and
content-operation ceiling
([mcp-oauth-delegation](../../openspec/specs/mcp-oauth-delegation/spec.md),
[mcp-content-server](../../openspec/specs/mcp-content-server/spec.md),
[ADR 0015](../adr/0015-mcp-publication-scope.md)).

- Issuer and resource URLs derive from validated `LACE_PUBLIC_BASE_URL`, never
  from forwarding headers. Flows use S256 PKCE, explicit first consent and the
  existing sign-in form through a short-lived, server-bound continuation; no
  client-controlled URL metadata is fetched.
- The shared application authorizer checks every operation before protected
  work; delegated operations default to deny. Publication needs the publish
  scope and the current role permission. Unpublishing, deletion, revert,
  duplicate, media and administrative operations are never grantable, even to
  an administrator.
- The application owns the tool-to-operation mapping. The same operation
  permission determines the scope for MCP requests, delegated actor authority,
  and the corresponding REST route metadata.
- Credentials do not cross boundaries: a cookie, build token or import token
  does not authenticate MCP, and an MCP token does not authenticate admin REST.
- Grant state and current roles are checked on every request and refresh
  without positive cross-request caching. Code redemption and refresh have one
  winner; refresh replay revokes the family. Credentials are hashed or
  encrypted at rest and signing keys are durable.
- Account-security events invalidate grants alongside sessions even while MCP
  is disabled, and re-enabling cannot revive them; ordinary sign-out leaves
  connections independent. Additive migrations and bounded indexed cleanup
  reuse existing infrastructure.
- Host and Origin policy stays explicit, permitting origin-less native clients
  without widening cookie trust. Logs exclude credentials, tool arguments and
  authorization query strings. Disabling MCP blocks issuance, renewal and use
  without dropping tables.

### Rate limits

The matched route policy selects the operation and whether it counts by actor
or by trusted client. Namespace defaults cover unmatched requests where an
existing boundary applies to the whole namespace.

Rate limits use a portable fixed-window SQL projection (`rate_limit_buckets`),
so behavior does not depend on one process or Worker isolate. The key is an
HMAC of the operation plus the relevant actor, email or client IP; raw IPs and
emails are never stored. Successful requests count too, and refusals carry
`Retry-After`. The defaults are stated by
[bootstrap-user-token-abuse-controls](../../openspec/specs/bootstrap-user-token-abuse-controls/spec.md)
(10 sensitive auth attempts per 15 minutes, 5 setup attempts per hour,
20 token-management attempts per hour per administrator, 30 uploads per minute
per actor) and by the invitation, password-recovery, self-service, MCP and
OAuth specs. Invitation inspection and acceptance and reset requests and
confirmations count against the per-client sensitive auth limit; password
changes count against it per actor. Deployments may lower these limits.
Direct creation shares the per-administrator invitation and administrative
password-reset limit.
Expired buckets are removed by the same scheduled maintenance as expired
idempotency rows.

Node resolves the client from the transport peer and accepts a validated
forwarded chain only from configured trusted proxies; Cloudflare resolves it
at trusted Worker ingress. The resolved identity is retained for the whole
request, including body buffering, and shared by Lace and provider sign-in
limits. Without trusted ingress metadata both use `0.0.0.0`; caller headers
cannot replace it.

### Security requirements

- secure, HTTP-only cookies in production;
- CSRF and origin protection according to Better Auth requirements, with
  explicit trusted origins;
- rate limiting for authentication and upload endpoints;
- MIME type, file-size and filename validation for uploads;
- no secrets in generated client bundles;
- same-origin admin and API deployment by default;
- audit-friendly actor IDs on all content mutations;
- the Cloudflare bundle enables the Better Auth compatibility flag required
  for `AsyncLocalStorage`, covered by the Cloudflare smoke test.

### Protected draft preview (selected PV1 scope)

Preview creation requires a browser session with `content:write`; viewing
requires current `content:read`. Guest, import, MCP and public build credentials
do not authorize preview access. An origin-bound, browser-bound, one-use
handoff creates a host-only preview cookie tied to the original Lace session.
Every private preview HTML or resource request checks the live parent session,
current permission and generation validity before storage access. Logout,
revocation and account disablement deny subsequent requests without waiting
for the cookie or package to expire. The preview hostname exposes no admin API.

Site-owned preview scripts run on a different origin from the admin. The
admin may embed that origin in an iframe when both HTTPS origins are same-site;
other configurations open a top-level tab. Private resources use `no-store`,
never an unauthenticated bucket URL or a public CDN cache. Public content and
its media endpoints retain their existing policy.
See [ADR 0033](../adr/0033-protected-static-draft-preview.md).
