# cloudflare-worker-composition Specification

## Purpose
Defines how the Cloudflare Worker composes D1, R2, optional KV, static admin
assets, secrets, Better Auth, and the project-owned configuration into the same
portable API behavior as the Node deployment.

## Requirements

### Requirement: Worker bindings and secrets are validated without disclosure
The Worker SHALL require a D1 binding, an R2 binding, an authentication secret,
and an absolute public base URL, and SHALL accept an optional KV cache binding,
an optional static-assets binding, an optional HTTPS deploy-hook URL secret, an
optional deploy-hook timeout from 1 to 60000 ms, an optional environment mode,
and an optional bounded storage timeout. It SHALL validate them once per isolate
before serving application traffic. When validation fails, API requests SHALL
receive a sanitized `503` error envelope and the Worker SHALL log only the names
of affected bindings or variables, never a supplied value.

#### Scenario: Valid bindings serve the API
- **WHEN** the Worker starts with valid required bindings and secrets
- **THEN** health, public, admin, and auth routes are served by the portable
  application backed by D1 and R2

#### Scenario: A required secret is missing
- **WHEN** the authentication secret or public base URL is absent or invalid
- **THEN** requests receive a sanitized `503` response and logs name only the
  affected variable

#### Scenario: Deploy-hook timeout is out of range
- **WHEN** the deploy-hook timeout is `0`, above `60000`, or not an integer
- **THEN** requests receive a sanitized `503` response and logs name only the
  deploy-hook timeout variable

### Requirement: Worker composition matches Node application behavior
The Worker SHALL compose the same portable application as Node: content, media,
build, and security capabilities backed by D1 and R2, D1 security persistence,
HMAC rate limiting keyed by the Cloudflare-provided client IP, and the
statically imported, normalized project configuration. No request SHALL select
or evaluate a configuration module. When a deploy-hook URL is configured, build
dispatch SHALL use the Cloudflare deploy-hook trigger. When no deploy-hook
trigger is configured, build dispatch SHALL record the same sanitized
trigger-unavailable failure as an unconfigured Node deployment.

#### Scenario: Same request gives the same response
- **WHEN** an authenticated admin creates, saves, and publishes an entry through
  the Worker and through Node with equal configuration
- **THEN** both return equal response contracts and enqueue one site-build event

#### Scenario: Deploy hook is configured
- **WHEN** a build event is dispatched by a Worker with a deploy-hook URL secret
- **THEN** the deploy hook is called and its mapped result is recorded on the
  build

#### Scenario: Deploy hook is absent
- **WHEN** a build event is dispatched by a Worker without a deploy-hook URL
- **THEN** the attempt is recorded as a sanitized `trigger_unavailable` failure

### Requirement: Better Auth runs on D1 with its compatibility flag
The Worker SHALL run Better Auth email/password sessions against D1 with the same
closed-enrollment, same-origin, trusted-origin, and disabled-account rules as
Node. Its Worker configuration SHALL enable the `nodejs_compat` compatibility
flag that Better Auth requires for `AsyncLocalStorage`. Session cookies SHALL be
`Secure` unless the Worker is explicitly configured for development mode.

#### Scenario: Bootstrapped administrator signs in on the Worker
- **WHEN** setup completes through the Worker and the administrator signs in
- **THEN** the session resolves to the administrator actor on subsequent admin
  requests

#### Scenario: Compatibility flag is present
- **WHEN** the Worker configuration is inspected
- **THEN** it declares the `nodejs_compat` compatibility flag

### Requirement: Built admin assets are served under /admin behind API routing
The Worker SHALL route `/api/*` and `/health/*` to the portable application
before any static asset, and SHALL serve compiled admin files under `/admin/`
from the static-assets binding, redirecting `/admin` to `/admin/` and falling
back to the admin entry document for extensionless client routes. A missing
asset with an extension SHALL return `404`, and non-`GET`/`HEAD` admin asset
requests SHALL return `405`.

#### Scenario: Admin client route is refreshed
- **WHEN** a browser requests `/admin/content/posts`
- **THEN** the Worker returns the admin entry document

#### Scenario: API path shadows no asset
- **WHEN** a request targets an unknown `/api/v1/...` path
- **THEN** it receives the API `404` error envelope rather than an admin asset

### Requirement: KV cache is optional and never authoritative
The Worker SHALL use a no-op cache unless a KV binding is configured. A
configured KV cache SHALL treat missing, malformed, or failing reads as misses
and SHALL ignore write and delete failures, so correctness never depends on KV
presence or freshness.

#### Scenario: KV is absent or stale
- **WHEN** the Worker runs without a KV binding or KV returns a stale or
  malformed value
- **THEN** request results are unchanged because the cache is treated as a miss

### Requirement: Worker bundle is runtime-portable
The deployable Worker bundle SHALL contain no Node SQLite driver, S3 client,
native image library, Node filesystem access, or secret value. Secrets SHALL be
supplied only through Worker secret bindings.

#### Scenario: Bundle is inspected
- **WHEN** the Worker is bundled for deployment
- **THEN** the output contains no `better-sqlite3`, `@aws-sdk`, `sharp`, or
  `node:fs` module and no configured secret value

### Requirement: Worker readiness requires a current D1 schema
The Worker SHALL verify that the selected D1 database has every checked-in migration before reporting readiness. A missing migration or unavailable migration table SHALL produce an unavailable readiness response without exposing binding values. The Worker SHALL not apply migrations on startup or on a health request.

#### Scenario: Remote deployment has not migrated
- **WHEN** a deployed Worker receives a readiness probe against D1 with a pending migration
- **THEN** readiness returns unavailable while the migration remains pending

### Requirement: Worker composes optional Pages tracking
The Worker SHALL validate the optional Pages tracking settings together with its other bindings, without disclosing values, and SHALL compose a site-build tracker backed by the D1 repository, the Worker clock, and a Pages deployment reader when tracking is configured, or by no reader otherwise. The deploy-hook trigger SHALL be told whether tracking is configured.

#### Scenario: Tracking settings are valid
- **WHEN** the Worker starts with a deploy hook and valid Pages tracking settings
- **THEN** identified hook acceptances are tracked and scheduled runs read the Pages deployment with the configured token

#### Scenario: Invalid tracking timeout
- **WHEN** `LACE_PAGES_TRACKING_TIMEOUT_MINUTES` is `4`, `1441`, or not an integer
- **THEN** requests receive the sanitized `503` and logs name only that variable

### Requirement: Worker identifies its bundled engine release
The Worker composition SHALL supply the bundled Cloudflare platform package's complete release version as server environment metadata in local and deployed consumer Workers. It SHALL NOT report `0.0.0` by default, infer a release from request headers or consumer package versions, or require an operator-maintained version variable. Release identity SHALL be available without filesystem access or an external request. Settings-status and OpenAPI metadata SHALL agree with the bundled engine artifact, and the matching packaged admin SHALL render that server-confirmed version.

#### Scenario: Independent local Worker identifies itself
- **WHEN** a generated consumer bundles an installed Cloudflare platform package and runs locally
- **THEN** authenticated settings status and OpenAPI report that package's full engine version without access to the engine checkout

#### Scenario: Consumer project has another version
- **WHEN** the user-owned project version differs from the installed engine release
- **THEN** Worker operational metadata still identifies the installed engine release

### Requirement: Remote backup coordinates a deployment-wide maintenance window

An opted-in Cloudflare production installation SHALL use a durable
installation-wide coordinator that remains available to the runner while
D1 or R2 is unavailable. It SHALL serialize closing writer admission
against all active work across Worker isolates. It SHALL cover requests
including authentication, MCP and media, scheduled dispatch, and deferred
or streamed work that can mutate the source. Newly blocked HTTP work
SHALL receive a temporary unavailable response. A blocked scheduled
invocation SHALL make no changes to its queued CMS work.

A separately authenticated runner-only control path SHALL report
readiness and coordinate only the fixed backup job. It SHALL remain
available during maintenance without relying on the source database or
media bucket. The runner SHALL verify the active Worker deployment and
its bindings against the fixed D1/R2 target and require exclusive control
of external writers for the window. It SHALL begin capture only after
writer admission is closed and all admitted work has positively settled.
No missing heartbeat, timeout or expired permit may be treated as proof
of quiescence. The coordinator SHALL persist the closed state across
restart until the owning run has confirmed both capture and D1 export
termination or the operator has performed the documented recovery. The
coordinator SHALL accept release for the exact current run and claim
generation. A runner crash or an unresolved export journal SHALL preserve
the fence.

#### Scenario: Concurrent ingress, cron and post-commit work cross the pause

- **WHEN** one isolate uploads media while another runs scheduled work and
  a third requests new write work after the barrier closes
- **THEN** new work is refused and capture waits for positive settlement of
  every admitted operation and its deferred writes before reading D1 or R2

#### Scenario: A permit is orphaned or a binding drifts

- **WHEN** an admitted invocation loses its completion acknowledgement, or
  the active deployment does not match the fixed D1/R2 target
- **THEN** capture is blocked and the status or operator recovery context
  identifies the issue without treating a timeout as successful drain

#### Scenario: The runner loses its connection mid-capture

- **WHEN** the runner disconnects or the coordinator is restarted during a
  remote capture
- **THEN** writer admission remains durably closed until capture
  termination is confirmed, no other capture starts, and verified
  resumption restores normal dispatch and request handling

### Requirement: Schedule availability follows Worker delivery configuration

The Worker SHALL require a usable `PUBLICATION_QUEUE` producer and explicitly enabled processing for schedule intake. The schedule controls SHALL be independent of bulk publication admission. Missing delivery configuration SHALL disable schedule processing without disabling immediate publication or other independent operations.

#### Scenario: Queue binding is absent
- **WHEN** both schedule controls are enabled but the producer is missing or lacks a send operation
- **THEN** authorized reads show disabled intake, fresh PUT returns 503 and cron and old deliveries leave existing appointments untouched
- **AND** authorized cancellation and immediate publication remain available

### Requirement: The shared Queue routes one strictly validated delivery

Each schedule notification SHALL contain exactly `{ "version": 1, "type": "publication-schedule", "scheduleId": "<id>" }` with a valid identifier. The consumer SHALL handle at most the first message per invocation and retry every extra message without executing it. Existing publication-group and Trash messages SHALL keep their separate protocols. Execution SHALL derive content and authority only from durable state.

#### Scenario: A mixed batch arrives
- **WHEN** the first message is a valid schedule delivery followed by group and Trash deliveries
- **THEN** only the named appointment can be processed and both extras are retried for their original handlers
- **AND** a group or Trash message delivered first still follows its own handler even while schedules are paused

#### Scenario: The envelope is invalid
- **WHEN** a message has an unknown version, invalid identity, mixed discriminators or an additional actor, draft or timing field
- **THEN** the consumer acknowledges the invalid message without performing a lookup or mutation and logs only a safe diagnostic

#### Scenario: Two deliveries race or arrive late
- **WHEN** concurrent messages target one appointment or a delayed message targets a replaced, cancelled or completed identity
- **THEN** at most one live attempt runs, stale deliveries cannot change the successor and a committed publication has one public increment and one logical build request

#### Scenario: A delivery cannot confirm progress
- **WHEN** storage fails before the consumer can establish a durable outcome
- **THEN** the consumer requests bounded transport retry and minute recovery remains possible after transport retries end
- **AND** a delivery before a durable backoff or lease deadline consumes no additional attempt

### Requirement: Backup permits cover schedule work and post-commit dispatch

On installations using managed backup, the Worker SHALL hold writer admission for the full cron or consumer invocation including deferred writes. A Queue invocation that commits inserted or coalesced outbox work SHALL run one ordinary best-effort post-commit pass. No other schedule delivery SHALL trigger a pass. Dispatch failure SHALL leave committed work recoverable through ordinary outbox recovery.

#### Scenario: The maintenance fence closes
- **WHEN** an enabled deployment denies a new cron or Queue invocation a writer permit
- **THEN** no notification is reserved or sent, no appointment changes and blocked Queue work remains recoverable

#### Scenario: Backup begins after writer admission
- **WHEN** a permitted consumer commits publication and its dispatch pass is still active
- **THEN** capture waits for positive settlement including that pass and an uncertain write keeps the backup fence closed

#### Scenario: The pass fails or there is nothing to dispatch
- **WHEN** a publication commits but dispatch fails and the delivery repeats
- **THEN** the receipt remains published and ordinary outbox recovery can dispatch the build without a second publication or a new pass from the duplicate
- **AND** a current result, rejection, deferral or rolled-back attempt registers no pass
