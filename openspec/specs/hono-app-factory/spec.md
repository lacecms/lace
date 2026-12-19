# hono-app-factory Specification

## Purpose

Defines the portable HTTP content boundary that gives Node and Cloudflare the
same validated API, operational behavior, and safe static-admin fallback.

## Requirements

### Requirement: Runtime-neutral API composition
The system SHALL construct the versioned HTTP application from normalized
configuration, portable content and public-read capabilities, actor resolution,
rate limiting, structured logging, health checks, environment metadata, and an
optional admin-asset responder supplied by the runtime composition root. The
HTTP package SHALL not require database, object-storage, Node, or Cloudflare
types. The application SHALL expose generated OpenAPI at
`/api/v1/openapi.json`, with the versioned content routes and their shared
request, response, and error representations.

#### Scenario: Equivalent runtimes compose one API surface
- **WHEN** Node and Cloudflare composition roots provide equivalent portable
  capabilities and environment metadata
- **THEN** each application exposes the same versioned routes and contract
  representations without the HTTP package importing either runtime adapter

#### Scenario: Documentation is requested
- **WHEN** a client requests `/api/v1/openapi.json`
- **THEN** it receives generated OpenAPI describing the versioned content
  routes from the shared transport contracts

### Requirement: Operational request boundary is safe and observable
The system SHALL assign every request a request identifier, include it in the
response, and emit one structured completion record containing the request
identifier, route, status, duration, and authenticated actor identifier when
available. It SHALL apply configured request-rate limits and JSON/body-size
limits before protected or mutation work runs. It SHALL return the shared
sanitized error envelope for contract validation, authorization, known
application failures, malformed bodies, body-limit failures, and unexpected
exceptions; no response or log record SHALL disclose stack traces, SQL text,
credentials, or raw request bodies.

#### Scenario: A malformed oversized mutation arrives
- **WHEN** a request exceeds the configured body limit or cannot be decoded as
  JSON for a content mutation
- **THEN** it is rejected before a mutation capability runs with a sanitized
  stable error envelope and is recorded with its request identifier

#### Scenario: A request fails unexpectedly
- **WHEN** an unclassified exception escapes route processing
- **THEN** the client receives only the stable internal-error envelope while
  the completion record contains the request identifier and no secret or raw
  exception content

### Requirement: Liveness and readiness stay separate from content routes
The system SHALL expose unauthenticated `GET /health/live` and
`GET /health/ready` endpoints. Liveness SHALL confirm that the HTTP process can
serve requests without checking dependencies. Readiness SHALL use the supplied
cheap readiness capability to report unavailable configuration or required
dependencies without performing an expensive external operation. Health
endpoints SHALL not be handled by the admin fallback or versioned API router.

#### Scenario: A dependency is unavailable
- **WHEN** the readiness capability reports configuration or database
  unavailability
- **THEN** `GET /health/ready` reports failure while `GET /health/live`
  continues to report that the HTTP process is alive

### Requirement: Public and admin content routes honor shared contracts
The system SHALL provide the `/api/v1` public content endpoints for configured
pages, configured collection lists and items, lookup by public path, and build
export, plus the authenticated admin endpoints for content-model metadata,
model entry listing and creation, entry loading, complete-draft save,
publication, and deletion. Requests and responses SHALL validate against the
shared REST contracts before dispatch and serialization. Admin routes SHALL
resolve an actor before application work and preserve the shared authorization,
revision-precondition, and idempotency behavior. Public routes SHALL return
only immutable published content and SHALL not require an admin actor.

#### Scenario: An editor saves a complete draft through HTTP
- **WHEN** an authenticated editor sends a valid complete-draft request with a
  valid revision precondition to an entry they may write
- **THEN** the application receives the normalized actor and complete draft,
  and the response contains the updated entry DTO rather than persistence data

#### Scenario: An unauthenticated caller requests an admin entry
- **WHEN** a caller has no resolved actor and requests an admin content route
- **THEN** the request returns `401` `AUTHENTICATION_REQUIRED` before a
  content read or mutation capability runs

#### Scenario: A public collection page is requested
- **WHEN** a caller requests a configured collection with a valid opaque cursor
- **THEN** the response contains only that collection's published entries and
  a continuation cursor that can be supplied to the same collection route

### Requirement: Entry detail tags are issued after authorization
The admin detail route SHALL return the REST draft tag on successful reads
through the existing session or import credential path. Missing, forbidden
and not-found responses SHALL contain the existing sanitized envelope
without a draft tag. The HTTP adapter SHALL resolve the revision from the
existing JSON and header inputs and pass one revision to the application
command. The application and persistence SHALL retain their existing
authorization, atomic concurrency checks and idempotency behavior.

#### Scenario: Import clients and session clients see the same tag
- **WHEN** an authorized import client and an authorized session reader
  each load the same entry revision
- **THEN** both successful reads carry the same draft tag and revision

#### Scenario: An entry is unavailable
- **WHEN** a caller lacks access or an authorized caller requests an
  unknown entry ID
- **THEN** the response uses the existing authentication, authorization or
  not-found outcome without revealing a tag

### Requirement: Build export supports version-derived conditional reads
The system SHALL derive every build-export page's ETag from the
published-state version of that page. On a first-page request (no `after`)
with a matching `If-None-Match` value, it SHALL return `304 Not Modified`
with the ETag and SHALL NOT load export content. On a first-page request with
a missing or non-matching value, it SHALL return the validated first page and
its version-derived ETag. A continuation request (`after` present) SHALL
ignore `If-None-Match` and SHALL return the validated continuation page or the
version-changed error. A malformed conditional tag SHALL be rejected as a
shared validation error on every page request.

Both Node and Worker composition roots SHALL accept strong and weak
version-derived `If-None-Match` values and compare their encoded versions.
The origin SHALL return a strong current ETag on `200` and `304`.
Authorization SHALL be checked before a conditional response and before any
page read. A `200` ETag SHALL encode the version of the returned page,
including when a publication happens after the initial version lookup.

#### Scenario: A build consumer already has the current export
- **WHEN** a first-page request's `If-None-Match` encodes the current
  published-state version
- **THEN** the build-export endpoint returns `304` without loading export
  content

#### Scenario: Publication has advanced the version
- **WHEN** a first-page request's `If-None-Match` encodes an older valid
  version
- **THEN** the endpoint loads and returns the current first page with the new
  ETag

#### Scenario: Weak conditional read skips export loading
- **WHEN** an authorized consumer sends a weak tag encoding the current
  version on a first-page request
- **THEN** each runtime returns an empty `304` without loading the export

#### Scenario: A publication follows a weak conditional read
- **WHEN** a consumer received `304` for a weak tag and another publication
  advances the version
- **THEN** its next first-page read with that tag returns `200`, the new
  published content and its new strong version tag

#### Scenario: A continuation page ignores the conditional header
- **WHEN** a continuation request with a valid cursor for the current version
  also carries `If-None-Match` for that version
- **THEN** the endpoint returns `200` with the continuation page and its
  version ETag

#### Scenario: A conditional read lacks authorization
- **WHEN** a caller without a valid build credential supplies the current weak
  tag
- **THEN** the protected export denies access rather than returning `304`

### Requirement: Admin assets cannot mask API or health failures
The system SHALL delegate a non-API, non-health request to the supplied
built-admin responder when one is configured. It SHALL never delegate paths
under `/api/` or either health endpoint to that responder; unmatched paths in
those namespaces SHALL retain their API or health failure response.

#### Scenario: A browser loads an admin client-side route
- **WHEN** the built-admin responder is configured and the browser requests a
  non-API, non-health client-side route
- **THEN** the application delegates the request to that responder

#### Scenario: An unknown API path is requested
- **WHEN** a request under `/api/` does not match a versioned endpoint
- **THEN** it receives an API failure response and never receives the admin
  application fallback

### Requirement: Authentication routes and protected routes have separate boundaries
The system SHALL dispatch `/api/auth/*` to the configured authentication
provider before catch-all API and admin-asset fallback routes. It SHALL resolve
an actor only for protected routes and SHALL leave health endpoints and
documented public content routes unauthenticated. Route handlers SHALL pass
the resolved actor to application use cases, which retain responsibility for
permission checks; handlers SHALL NOT compare role strings.

#### Scenario: Authentication route is not masked
- **WHEN** a request targets a known authentication-provider route below
  `/api/auth/`
- **THEN** the provider handles it rather than an API catch-all or admin asset
  responder

#### Scenario: Public route remains anonymous
- **WHEN** an unauthenticated caller requests a documented public content or
  health route
- **THEN** it receives that route's normal response without an actor-resolution
  attempt

#### Scenario: Protected route delegates authorization
- **WHEN** a validated editor requests an admin mutation that requires a
  permission the editor lacks
- **THEN** the route passes the actor to the application boundary and returns
  its shared authorization failure without comparing the role in the handler

### Requirement: Setup, security administration, and build export have distinct HTTP boundaries
The HTTP application SHALL expose setup-admin only while setup remains
incomplete, resolve an administrator actor for user and build-token
administration, and accept a build credential only at build export or the
build thumbnail route. It SHALL
run the applicable rate-limit check before setup, authentication, token, or
upload work; an exhausted result SHALL return the shared `RATE_LIMITED` error
with `Retry-After`. Route handlers SHALL pass portable commands and actors to
the supplied boundaries and SHALL NOT query persistence or compare role
strings.

On Node and Cloudflare, the HTTP application SHALL register build export only
when its composition provides a callable build-token verifier. Without the
verifier, requests to the export path SHALL receive the standard API
not-found response for the request method, generated OpenAPI SHALL omit the
operation, and the application SHALL continue serving its other configured
routes. With the verifier, the application SHALL require successful build-token
authorization before reading the published-state version, reading any export
page or returning a conditional `304`. Missing or rejected credentials SHALL
receive the existing `401 AUTHENTICATION_REQUIRED` response with
`Cache-Control: no-store` and `WWW-Authenticate: Bearer realm="lace"`.

#### Scenario: A build credential is used at an admin route
- **WHEN** a caller supplies a valid build credential to an administrative
  user or token-management route
- **THEN** the route denies the request because build credentials do not
  provide a browser actor

#### Scenario: Build verification is unavailable
- **WHEN** the app is composed without a callable build-token verifier
- **THEN** `GET` and `HEAD /api/v1/public/build-export` return the API `404`,
  no export work runs, generated OpenAPI omits build export and ordinary
  public routes remain available

#### Scenario: Conditional export requires authentication
- **WHEN** a caller without a valid build token requests a configured export
  with a matching `If-None-Match` or asks for a continuation page
- **THEN** the request receives `401` with the Bearer challenge before any
  published-state version or export page is read

#### Scenario: Verified build export keeps its contract
- **WHEN** a caller supplies a valid build token to a configured export
- **THEN** the export retains its published-only paging and conditional read
  behavior, and generated OpenAPI documents the operation with build-token
  security

### Requirement: Media HTTP routes separate draft administration from public delivery
The HTTP application SHALL expose authenticated `GET` and `POST`
`/api/v1/admin/media`, authenticated `DELETE /api/v1/admin/media/:mediaId`,
authenticated `POST /api/v1/admin/media/:mediaId/retry-deletion`, and
authenticated `GET /api/v1/admin/media/:mediaId/preview` routes. The list and
preview routes SHALL require the media lifecycle read permission, while upload,
deletion, and retry deletion SHALL retain the media lifecycle write permission. It SHALL expose
anonymous `GET /api/v1/public/media/:mediaId` only when the supplied public-read
capability finds a reference from a current published snapshot. A non-existent,
draft-only, deleting, or unreferenced media ID SHALL have the same public
not-found response and SHALL not be probed through object storage.

#### Scenario: An administrator uploads and previews media
- **WHEN** an actor with the required permissions sends one valid multipart
  `file` and then requests its admin preview
- **THEN** the API returns validated media metadata for upload and streams the
  verified binary only to that authenticated actor

#### Scenario: Anonymous draft probing is denied without disclosure
- **WHEN** an anonymous caller requests a media ID used only by a draft or not
  present in a current published snapshot
- **THEN** the public route returns the stable not-found response without
  resolving the object or revealing whether the ID exists

#### Scenario: A deletion request is accepted for asynchronous processing
- **WHEN** an authorized writer deletes an eligible active media item
- **THEN** the API returns its deleting metadata with an accepted status and
  does not synchronously delete its binary object

#### Scenario: An authorized administrator retries terminal deletion failure
- **WHEN** an actor with media lifecycle write permission posts a retry request
  for an unreferenced `delete_failed` media item
- **THEN** the API returns accepted deleting metadata and does not synchronously
  access or delete the binary object

### Requirement: Media ingestion has an independent streaming size boundary
The HTTP application SHALL consume a multipart media upload as a bounded binary
stream and reject it at the 10 MiB media limit even when its request has no
trustworthy content length or the general JSON body limit is lower. It SHALL
reject missing, duplicate, or non-file multipart parts before creating metadata,
and shall discard/cancel a rejected stream without forwarding bytes beyond the
media limit to object storage.

#### Scenario: Streaming upload crosses the media limit
- **WHEN** a multipart file's cumulative bytes cross 10 MiB while arriving from
  a chunked request
- **THEN** the route returns the stable payload-too-large error and does not
  create a stored object or media metadata row

### Requirement: Administrator can read a small operational status
The server SHALL expose `GET /api/v1/admin/settings/status` to an authorized administrator. Its validated response SHALL report readiness, the number of configured content models, and `engineVersion`, the complete running CMS release supplied by the runtime composition. It SHALL reveal no connection string, credential, or private configuration value. An editor or viewer SHALL receive the standard authorization denial. Build credentials and anonymous callers SHALL NOT gain access to this response. Existing readiness semantics SHALL remain unchanged; the version SHALL NOT imply successful publication or deployment.

#### Scenario: Administrator reads status
- **WHEN** an authenticated administrator requests settings status
- **THEN** the response reports current readiness, configured-model count and the complete running CMS release, including its prerelease suffix

#### Scenario: Editor requests status
- **WHEN** an authenticated editor requests settings status
- **THEN** the response denies access without returning operational status

#### Scenario: Non-administrator credentials request status
- **WHEN** a viewer, anonymous caller or build credential requests settings status
- **THEN** the standard authorization boundary rejects the request without returning operational status

### Requirement: Administrator build routes preserve the actor boundary
The HTTP application SHALL expose versioned authenticated administrator routes for manual build request and failed-build retry. Routes SHALL validate the shared request and response contracts and call actor-checked application commands. They SHALL not synchronously run a build.

#### Scenario: Administrator queues a build
- **WHEN** an authenticated administrator posts a valid manual build request
- **THEN** the route returns the durable queue receipt without waiting for a build trigger

#### Scenario: Editor attempts retry
- **WHEN** an authenticated editor posts a retry for a failed build
- **THEN** the route denies the action without enqueueing work

### Requirement: Versioned build read routes expose persisted history
The HTTP application SHALL expose authenticated `GET /api/v1/admin/site-builds`
and `GET /api/v1/admin/site-builds/:buildId` routes with shared validated
response contracts. History SHALL return cursor pages in descending order of
request time then build ID, under the existing session `content:read`
permission. A missing build SHALL return the standard not-found envelope.
Existing administrator build request and retry routes SHALL remain compatible.

#### Scenario: History request
- **WHEN** an authenticated actor requests the list and follows its
  continuation
- **THEN** the route returns successive bounded newest-first pages of
  validated build records, including records older than the initial page

#### Scenario: Missing detail
- **WHEN** an authenticated actor requests an unknown build ID
- **THEN** the route returns the standard 404 response

### Requirement: Session-summary and email-test routes keep the actor boundary
`GET /api/v1/admin/session` SHALL resolve the actor through the protected
actor boundary, SHALL return the validated session summary for any
authenticated Lace role, and SHALL return the sanitized unauthenticated
envelope without a valid session. `POST /api/v1/admin/settings/email-test`
SHALL accept no request body fields. It SHALL require `settings:manage`
through the application use case, address the message only to the acting
user's persisted email, and return the validated email-test result with
status `200` for both `sent` and `failed` outcomes. It SHALL apply a portable
per-actor rate limit of at most 5 requests per hour, after which it SHALL return
the sanitized rate-limit envelope without contacting the provider.
`GET /api/v1/admin/settings/status` SHALL include the email status computed
from the composed provider without contacting it. Settings status, build-token
routes and build request/retry SHALL authorize `settings:manage`, the same
permission that gates the admin Settings and build actions. Both runtimes SHALL
expose identical routes and responses.

#### Scenario: Viewer requests a test email
- **WHEN** a viewer calls `POST /api/v1/admin/settings/email-test`
- **THEN** the response is the authorization-denied envelope and no message is
  sent

#### Scenario: Request names another recipient
- **WHEN** an administrator calls the email-test route with a body naming a
  recipient
- **THEN** the request is rejected by validation and no message is sent

#### Scenario: Test emails exceed the limit
- **WHEN** an administrator sends a sixth test email within one hour
- **THEN** the response is the rate-limit envelope and the provider is not
  contacted

#### Scenario: Editor requests settings administration
- **WHEN** an editor, who lacks `settings:manage`, requests settings status or
  creates a build token
- **THEN** each request receives the authorization-denied envelope

#### Scenario: Anonymous visitor requests the session summary
- **WHEN** a request without a session calls `GET /api/v1/admin/session`
- **THEN** the response is the unauthenticated envelope

### Requirement: Account routes keep their actor, token and rate-limit boundaries
The HTTP application SHALL expose these routes on both runtimes with identical
responses.

- **Public, without a session**
  - `POST /api/v1/invitations/inspect` and `POST /api/v1/invitations/accept`.
  - `POST /api/v1/password-reset/request`, which always returns `202` with an
    empty accepted body and schedules delivery without awaiting it.
  - `POST /api/v1/password-reset/confirm`, which returns `204`.
- **Any authenticated actor**
  - `PATCH /api/v1/account` and `POST /api/v1/account/password`.
  - `GET /api/v1/account/sessions` and `DELETE /api/v1/account/sessions/:sessionId`.
  - `POST /api/v1/account/sessions/revoke-others`.
- **Requiring `users:manage` through the use cases**
  - `POST /api/v1/admin/users` with a browser session.
  - `GET` and `POST /api/v1/admin/invitations`.
  - `POST /api/v1/admin/invitations/:invitationId/resend` and
    `DELETE /api/v1/admin/invitations/:invitationId`.
  - `POST /api/v1/admin/users/:userId/password-reset` and
    `POST /api/v1/admin/users/:userId/sessions/revoke`.

The direct creation route SHALL enforce the shared origin and credential
policy for session mutations. It SHALL return `201` with the shared creation
result and `Cache-Control: no-store`, the shared `422 VALIDATION_FAILED` envelope for
invalid requests, and `409 CONFLICT` for an address already used by an account
or a pending invitation. It SHALL share the existing per-administrator
invitation and administrative reset budget of at most 20 requests per hour.
An exhausted budget SHALL return `429 RATE_LIMITED` with `Retry-After` before
creation work or email delivery.

The HTTP application SHALL accept invitation and reset tokens only in JSON
bodies and SHALL omit them from paths, queries and request logs. Invalid
invitation and reset tokens SHALL return a single `410` invalid envelope
without distinguishing unknown, expired, consumed or revoked tokens.
Rate-limit checks SHALL run before token lookups and email delivery.

#### Scenario: Removed creation route
- **WHEN** an administrator posts an email, password and role to
  `/api/v1/admin/users`
- **THEN** the response is `422 VALIDATION_FAILED` because the restored route rejects the removed password-bearing request shape, and no user is created

#### Scenario: Direct creation requires session authority
- **WHEN** a caller without a session, an editor, a viewer, a bearer-token client or a request with an untrusted origin attempts direct creation
- **THEN** the route returns the existing authentication or authorization denial without creating an account or sending email

#### Scenario: The shared account-management budget is exhausted
- **WHEN** an administrator exhausts the existing budget through invitation or admin reset operations and then attempts direct creation
- **THEN** the route returns `429` with `Retry-After` and creates nothing

#### Scenario: Anonymous account request
- **WHEN** a request without a session calls `GET /api/v1/account/sessions`
- **THEN** the response is the unauthenticated envelope

#### Scenario: Reset request response is immediate
- **WHEN** a reset is requested for an existing account and the email provider
  is slow
- **THEN** the `202` response is returned without waiting for delivery

### Requirement: Media metadata HTTP route enforces write permission and precondition
The HTTP application SHALL expose authenticated
`PATCH /api/v1/admin/media/:mediaId`, requiring the media lifecycle write
permission, a strict JSON body and the media `If-Match` precondition defined by
the REST contract. It SHALL parse and validate the body and header before
calling the media metadata update use case, SHALL return `404` `NOT_FOUND` for
an unknown media ID, and SHALL return `200` with the update result and the new
`ETag` header. `GET /api/v1/admin/media/:mediaId` SHALL also return the item's
`ETag` header. Neither response SHALL expose a storage key.

#### Scenario: An editor updates metadata
- **WHEN** an editor patches an active item's alt text with its current tag
- **THEN** the route returns `200`, the updated DTO with the new alt text, the
  build outcome, and the new `ETag`

#### Scenario: A viewer cannot update metadata
- **WHEN** a viewer sends a valid metadata update
- **THEN** the route returns `403` `AUTHORIZATION_DENIED` and the item is
  unchanged

#### Scenario: The detail read returns the version tag
- **WHEN** a viewer reads media details
- **THEN** the response carries an `ETag` equal to the quoted Unix
  milliseconds of the DTO's `updatedAt`

#### Scenario: An unknown item is not found
- **WHEN** an editor patches a media ID that does not exist
- **THEN** the route returns `404` `NOT_FOUND`

### Requirement: Media binary responses carry cache validators
Every successful response of `GET /api/v1/public/media/:mediaId` and
`GET /api/v1/admin/media/:mediaId/preview` SHALL carry a strong `ETag` that
identifies the immutable stored bytes of the item and therefore never changes
for that item, including when its descriptive metadata changes. The public
route SHALL send `Cache-Control: public, max-age=86400`; the admin preview
route SHALL send `Cache-Control: private, no-cache`. When a request's
`If-None-Match` lists that tag (weak comparison, or `*`), the route SHALL
answer `304 Not Modified` with the same `ETag` and `Cache-Control` and no body,
without reading object storage. A malformed `If-None-Match` SHALL be ignored
and the complete response returned. Authorization, eligibility and not-found
behavior SHALL be decided before any conditional evaluation, so media that is
unpublished, deleting, deleted or not visible to the caller never receives
`304`.

#### Scenario: A browser revalidates a published image
- **WHEN** a client that received published media with `ETag` `T` requests it
  again with `If-None-Match: T`
- **THEN** the response is `304` with `ETag` `T`, `Cache-Control: public,
  max-age=86400`, no body, and object storage is not read

#### Scenario: Metadata edits keep the binary tag
- **WHEN** a writer changes the alt text of published media and a client then
  requests its binary
- **THEN** the binary response carries the same `ETag` as before the edit

#### Scenario: An unpublished image is revalidated
- **WHEN** a client sends `If-None-Match` with the tag of media that no current
  publication uses any more
- **THEN** the response is the public not-found response, not `304`

#### Scenario: Admin preview revalidates privately
- **WHEN** an authenticated viewer requests a preview with a matching
  `If-None-Match`
- **THEN** the response is `304` with `Cache-Control: private, no-cache`,
  while an anonymous request with the same header receives the authentication
  failure

#### Scenario: A malformed validator is ignored
- **WHEN** a client sends `If-None-Match: not-a-tag` for published media
- **THEN** the response is `200` with the complete body and cache headers

### Requirement: Admin thumbnails use private authenticated delivery
The HTTP application SHALL expose `GET /api/v1/admin/media/:mediaId/thumbnail` as a browser-session-only route and require `content:read` with the original admin preview's active-item eligibility. It SHALL return the bounded derivative as `image/webp` with `Cache-Control: private, no-cache` and a strong `ETag` that identifies the returned bytes independently of the original binary and metadata validators. The response SHALL reveal no private storage location or credential.

Authorization and eligibility SHALL be evaluated before opening the stored derivative, attempting generation or evaluating a validator. A matching `If-None-Match`, including its supported weak or wildcard form, SHALL return `304` with the same cache headers and no body only for an available stored derivative. A malformed validator SHALL be ignored. An unknown or inactive item SHALL receive the existing admin media not-found response. An unavailable derivative for an eligible item SHALL return a sanitized `503 MEDIA_THUMBNAIL_UNAVAILABLE` with `Cache-Control: no-store`. This endpoint SHALL NOT redirect to an original.

#### Scenario: A signed-in viewer reads an unpublished thumbnail
- **WHEN** a viewer opens the thumbnail route for an active unpublished media item
- **THEN** the response contains a bounded WebP with private cache control and its own validator

#### Scenario: A previously valid validator is replayed after loss of access
- **WHEN** a request with a cached thumbnail validator arrives anonymously, with an import or build token, without content read permission, or after the item becomes inactive
- **THEN** the caller receives the applicable authentication, authorization or not-found response without thumbnail bytes or a `304`

#### Scenario: A thumbnail and original revalidate independently
- **WHEN** an authorized client sends the original's validator to the thumbnail route and later sends the thumbnail validator
- **THEN** the first response includes the thumbnail bytes and the second is a bodyless `304` with the thumbnail's cache headers

#### Scenario: A wildcard is sent with an unavailable derivative
- **WHEN** an authorized thumbnail request contains `If-None-Match: *` and the derivative is unavailable
- **THEN** the route responds with the sanitized unavailable error and provides no original, redirect or `304`

### Requirement: Build thumbnails have an authenticated published-media route
On Node and Cloudflare, the HTTP application SHALL register `GET /api/v1/public/build-media/:mediaId/thumbnail` when the published-media capability and build-token verifier are configured. It SHALL require the same verified Bearer credential and 401 challenge as build export, before any eligibility lookup or storage read. For eligible media, it SHALL return the same validated static `image/webp` bytes and strong derivative ETag as the admin route, with `Cache-Control: private, no-cache`. A matching strong, weak or wildcard `If-None-Match` SHALL return a bodyless 304 with the same cache headers only after verifying the token, current published eligibility and derivative availability. Malformed validators SHALL be ignored.

An eligible item with an unavailable derivative SHALL receive the sanitized `503 MEDIA_THUMBNAIL_UNAVAILABLE` response with `Cache-Control: no-store`. Unknown and ineligible items SHALL receive the same 404 as the public original route. Responses SHALL expose no storage location or credential and SHALL never redirect. The route SHALL follow the existing build-route policy and SHALL NOT grant new access to the session-only admin route.

#### Scenario: A valid build token fetches or revalidates a thumbnail
- **WHEN** a valid build token requests an eligible thumbnail and then requests it with its ETag
- **THEN** the first response is a bounded WebP and the second is a private bodyless 304

#### Scenario: A shared or unsigned client cannot probe the derivative
- **WHEN** an anonymous caller, session-only caller, import token, or revoked build token requests the route, even with a matching or wildcard validator
- **THEN** the server returns the build-token authentication response without checking media or contacting storage

#### Scenario: An unpublish invalidates eligibility
- **WHEN** an authorized caller uses a previously valid thumbnail ETag after the media loses its last published reference
- **THEN** the response is 404 and the server does not check derivative storage

#### Scenario: An eligible thumbnail cannot be generated
- **WHEN** a valid build caller requests eligible media and the derivative is unavailable, even with `If-None-Match: *`
- **THEN** the route responds with a sanitized and non-cacheable 503

#### Scenario: Build authentication is unavailable
- **WHEN** the server is composed without a build-token verifier
- **THEN** no build thumbnail route is registered

### Requirement: Optional MCP composition preserves the shared request boundary
The portable HTTP application SHALL accept an optional runtime-neutral MCP
request handler and explicit MCP-enabled state from its composition root. It
SHALL route MCP and its narrowly declared OAuth/discovery/account-connection
endpoints before asset fallback, using the same request identification,
sanitized logging and body/rate-limit infrastructure as existing routes.
MCP/protocol responses SHALL retain their own media types, OAuth challenges and
error envelopes rather than being rewritten as REST errors. Disabled MCP-only
routes SHALL return `404`, including method variants, without entering a
provider handler or serving HTML assets. Existing browser actor resolution
SHALL NOT accept an MCP token, and the MCP handler SHALL NOT fall back to browser
cookies or build credentials. Equivalent Node and Cloudflare composition SHALL
produce equivalent behavior without either adapter importing runtime-specific
database or Worker objects into the HTTP package.

#### Scenario: MCP request reaches a Worker with admin assets
- **WHEN** a client sends an enabled authenticated `/mcp` request to a deployment with admin SPA fallback
- **THEN** the request reaches MCP and receives its protocol response, never the admin HTML document

#### Scenario: Disabled method variant
- **WHEN** MCP is disabled and a client requests its discovery, registration or token path with any method
- **THEN** it receives `404` before provider work or asset fallback

#### Scenario: Shared observability
- **WHEN** a permitted MCP call succeeds or fails
- **THEN** it receives a request ID and one sanitized completion record without raw arguments or OAuth query parameters

### Requirement: Admin content handlers use shared content orchestration
Admin model discovery, entry listing/loading, creation and complete-draft save
SHALL delegate their application orchestration to the same operations used by
MCP, retaining shared contract projections. HTTP handlers SHALL remain
responsible for paths, queries, headers, cookies, status codes and conditional
responses, without a second metadata/read/authorization implementation. The
refactor SHALL preserve all existing browser content contracts, authentication
and non-MCP lifecycle behavior.

#### Scenario: Browser regression coverage
- **WHEN** the admin creates, loads and saves an entry after MCP is installed but disabled
- **THEN** its existing REST response shape, state, attribution and conflict behavior remain unchanged

### Requirement: Import credentials reach only a fixed admin route allowlist
The HTTP application SHALL accept an import credential only on these method and
path pairs, matched literally after routing:

- `GET /api/v1/admin/content-models`
- `GET /api/v1/admin/models/:modelKey/entries`
- `POST /api/v1/admin/models/:modelKey/entries`
- `GET /api/v1/admin/entries/:entryId`
- `PUT /api/v1/admin/entries/:entryId/draft`
- `POST /api/v1/admin/entries/:entryId/publish`
- `GET /api/v1/admin/media`
- `POST /api/v1/admin/media`
- `GET /api/v1/admin/media/:mediaId`
- `PATCH /api/v1/admin/media/:mediaId`
- `GET /api/v1/admin/import-credential`

Every other route below `/api/v1/admin/` or `/api/v1/account/`, including
unpublish, revert, duplicate, delete, link targets and impact, media deletion,
retry and preview, media tags, builds, session, users, invitations, settings,
build tokens and import tokens, SHALL deny a request
that carries a Bearer credential with the standard authorization denial and
SHALL NOT resolve a session for it. Allowlisted routes SHALL keep their
existing contracts, body limits, idempotency, preconditions, rate limits and
use-case authorization; uploads SHALL count against the 30-per-minute upload
limit of the creating user. Adding a route to the allowlist SHALL be an
explicit, tested change.

#### Scenario: Allowed draft save
- **WHEN** an import client saves a draft with the current revision through `PUT /api/v1/admin/entries/:entryId/draft`
- **THEN** the response matches a session save by the creating administrator

#### Scenario: Destructive route is closed
- **WHEN** an import client calls `DELETE /api/v1/admin/entries/:entryId`, `POST /api/v1/admin/entries/:entryId/unpublish` or `DELETE /api/v1/admin/media/:mediaId`
- **THEN** each request is denied and nothing changes

#### Scenario: Administration routes are closed
- **WHEN** an import client calls `GET /api/v1/admin/users`, `POST /api/v1/admin/import-tokens` or `GET /api/v1/admin/session`
- **THEN** each request is denied

#### Scenario: Publication without the publish capability
- **WHEN** a client with an import credential lacking `content:publish` calls the publish route
- **THEN** the shared authorization denial is returned and the entry is unchanged

### Requirement: Import-token administration and description routes have separate boundaries
`GET /api/v1/admin/import-tokens`, `POST /api/v1/admin/import-tokens` and
`DELETE /api/v1/admin/import-tokens/:tokenId` SHALL require a browser session
actor with `settings:manage`, SHALL apply the token-management rate limit
before issuance or revocation work, and SHALL reject build, MCP and import
credentials. `GET /api/v1/admin/import-credential` SHALL accept only an import
credential and SHALL describe that credential and the actor's effective
permissions; a session request to it SHALL be denied. The generated OpenAPI
document SHALL describe these routes.

#### Scenario: Editor attempts to issue an import credential
- **WHEN** an editor posts to `/api/v1/admin/import-tokens`
- **THEN** the shared authorization denial is returned and nothing is issued

#### Scenario: Import client describes its credential
- **WHEN** an import client without publishing calls `GET /api/v1/admin/import-credential`
- **THEN** the response names the credential, its expiry and the permissions `content:read`, `content:write` and `media:write`

### Requirement: Security and build administration routes defer authorization to application use cases

The HTTP application SHALL use application operations for build and import token administration, the import-credential description, users, invitations, account operations, setup, settings and site-build administration. Handlers SHALL resolve credentials and trusted session context, validate transport inputs, call the use case and map its outcome to the existing REST contract. Route metadata and middleware SHALL continue to enforce credential selection, origin and Fetch Metadata policy, body limits and rate limits. Handlers and route actor helpers SHALL delegate operation permissions and ownership to the application without calling account, session, token-management or profile persistence ports directly.

The application SHALL preserve the existing method/path inventory, credential matrix, response schemas, status codes and headers on Node and Cloudflare. Build export SHALL continue to use its callable credential verifier before any export read or conditional response. MCP SHALL expose only its existing six tools and use the same application content operations as REST. Administrative and account operations SHALL stay outside delegated MCP authority.

#### Scenario: HTTP authentication and use-case authorization return distinct outcomes

- **WHEN** a browser session is missing or invalid, or an authenticated editor sends a valid token-management request
- **THEN** the former receives the existing `401` with the route's session challenge, the latter receives `403`, and neither performs protected token work

#### Scenario: Build commands keep their authorization and validation precedence

- **WHEN** a viewer with a valid session submits a manual build or retry whose JSON body has an unexpected field, or an administrator submits the same request
- **THEN** the viewer receives the existing `403` and the administrator receives the existing validation error without enqueueing a build

#### Scenario: Credential kinds stay within their route boundaries

- **WHEN** a caller uses an import or MCP bearer credential alongside a valid cookie on a session-only management route, or uses only a session on the import-credential description
- **THEN** the request is denied without cookie fallback or disclosure of credential metadata

#### Scenario: Existing methods and responses match across runtimes

- **WHEN** equivalent Node and Cloudflare compositions serve an administrator, a signed-in viewer, an anonymous client and an authorized MCP client
- **THEN** the runtimes expose the same operation inventory and preserve the existing security responses, OAuth tool scope and OpenAPI contracts

### Requirement: Runtime compositions share one service composition

The HTTP package SHALL provide one runtime-neutral service composition that
receives only runtime adapters and settings (persistence, security, object
storage, image inspection, clock, identifier generation, list-query limits,
logging, email delivery, rate-limit persistence, client-address lookup,
authentication boundaries, optional MCP and OAuth adapters, readiness and
HTTP settings) and returns the content, media, link, build, account, security
administration and optional OAuth-connection use cases together with the
complete HTTP application input. The Node and Cloudflare composition roots
SHALL obtain their use cases and application input from it and SHALL NOT
construct those use cases themselves. Account flows and build and import token
administration SHALL use the composed clock, so token timestamps and
lifetimes follow the clock a runtime supplies. `LACE_API_DOCS_ENABLED` and
`LACE_MCP_ENABLED` SHALL be parsed by one shared rule that both runtime
settings parsers use, keeping the accepted values and the sanitized
diagnostics of the API documentation and MCP requirements. Route handlers
SHALL receive actor resolution and the application capabilities they call,
including the optional build-token verifier for build-export authentication.

#### Scenario: Both runtimes compose the same services

- **WHEN** Node and Cloudflare composition roots supply equivalent adapters
  and settings
- **THEN** both obtain their use cases and application input from the shared
  composition and expose the same routes, contracts and MCP availability

#### Scenario: Account token lifetimes follow the composed clock

- **WHEN** a runtime composed with a fixed clock issues an invitation or a
  password-reset token
- **THEN** its expiry is computed from the fixed clock

#### Scenario: An invalid feature flag is named once on both runtimes

- **WHEN** Node and the Worker receive a feature flag outside the accepted values
- **THEN** Node refuses startup and the Worker returns its sanitized
  invalid-environment response, each naming the variable exactly once and
  omitting the supplied value

### Requirement: Generated OpenAPI matches enforced HTTP behavior

The generated OpenAPI document SHALL describe, for every versioned product
operation the server registers, the status codes and bodies the server
actually returns:

- Every operation SHALL have a summary, a tag and its success status with
  the response schema the handler validates.
- An operation that validates path, query, header or body input SHALL
  document `422` with the shared error envelope. No operation SHALL document
  any other validation-error body or status.
- Query parameters that the handler reads SHALL appear as documented
  parameters with their bounds, even when the handler parses them itself.
- Every operation that requires a credential SHALL document `401` with the
  shared error envelope for a missing or unresolvable credential. An operation
  that can also refuse an authenticated actor SHALL document `403` with the
  shared envelope. Public operations SHALL document neither.

The document SHALL declare security schemes for the browser session cookie,
the build token and the import token. Each operation SHALL state which of
them it accepts:

- anonymous public reads require no credential.
- the build export and build media thumbnail require a build token.
- admin and account routes: session;
- routes on the import allowlist: session or import token, except the route
  that describes the presented import token, which accepts only the import
  token.

Documenting these facts SHALL NOT change any route's runtime behavior. A test
SHALL fail when the generated document breaks any of these rules or omits a
registered product route.

#### Scenario: Validation failure is documented as the server returns it

- **WHEN** a client reads the generated document for an operation that
  validates a JSON body
- **THEN** the operation documents `422` with the shared error envelope, and
  no operation documents a `"Validation Error"` body or a `400` validation
  response

#### Scenario: Created token is documented with its status

- **WHEN** a client reads the operation that creates a build token
- **THEN** it documents `201` with the created-token schema, including the
  one-time token value

#### Scenario: Hand-parsed public query parameters are documented

- **WHEN** a client reads the public collection, record and by-path
  operations
- **THEN** `after` and `limit` (1 to the maximum page size) or the required
  `path` appear as query parameters

#### Scenario: Denial status matches the classifier

- **WHEN** a client reads an admin operation that requires a session
- **THEN** it documents `401` with the shared error envelope for a missing
  credential and `403` for an insufficient permission

#### Scenario: Credentials are declared per operation

- **WHEN** a client reads the generated document
- **THEN** it finds security schemes for the session cookie, build token and
  import token. Anonymous public reads require no credentials. The build export and
  build media thumbnail require a build token. Allowlisted import routes
  accept a session or an import token

#### Scenario: Drift is caught

- **WHEN** a route is registered without a description, or an operation
  documents the default validation response
- **THEN** the OpenAPI contract test fails and names the method and path

### Requirement: Request completion identifies committed content mutations

On Node and Worker, the existing request completion record SHALL retain its request ID, resolved actor, HTTP and MCP completion fields as applicable. For a committed single-entry create, save, duplicate, revert, publish, unpublish or delete, it SHALL identify the operation, affected `entryId` and `modelKey`. The same rule SHALL cover the entry mutations exposed through MCP. Correlation metadata SHALL be request-scoped and derived from an authorized command result.

#### Scenario: A draft changes without public work

- **WHEN** a draft is created, saved, duplicated, reverted or deleted without requesting a build
- **THEN** the record for the response's `x-request-id` identifies the affected entry and model and omits build receipt fields
- **AND** a duplicate identifies the newly created entry and a deletion retains the deleted entry's identity

#### Scenario: A standalone mutation commits a publication build

- **WHEN** a publish, unpublish or published-entry deletion commits and inserts or coalesces a build event
- **THEN** the completion record includes the committed `eventId` and `targetVersion` for that mutation
- **AND** an operator can use that event ID as the Lace build ID once the dispatcher claims the event

#### Scenario: Concurrent publications share or split build work

- **WHEN** two publications coalesce before claim
- **THEN** each request records its own entry, model and committed target version, and both record the same surviving event ID
- **AND** a publication after claim records the ID of the next pending event

#### Scenario: An idempotent publication command replays

- **WHEN** publish or unpublish returns the stored result of a prior successful request
- **THEN** the new request identifies the entry, model and replay outcome without attributing a fresh enqueue to the replay

#### Scenario: A mutation is refused or rolled back

- **WHEN** authorization, input validation, a revision guard or an atomic write fails before commit
- **THEN** the request retains its normal completion diagnostics and contains no committed mutation or queue receipt
- **AND** submitted IDs or another concurrent request's receipt cannot populate those committed fields

#### Scenario: MCP starts a streamed response before the tool finishes

- **WHEN** a supported MCP tool call uses a streamed protocol response
- **THEN** the response carries the request ID and retains the SDK's response format
- **AND** its one completion record uses the tool outcome and any committed metadata from that exchange, even when the response headers were ready first

### Requirement: Collection publication uses bounded correlation metadata

A successful group submission SHALL record the model key and durable group ID. Its admission record SHALL omit selected entry lists, request keys and build receipt fields. An operator SHALL be able to follow the group ID to its stored result and closure summary, and from there to its covering event when one exists.

#### Scenario: A group finishes asynchronously

- **WHEN** a submitted group finishes on a later scheduler or queue invocation
- **THEN** its result and closure summary identify the covering event when any member newly published
- **AND** when no member newly published, they report no covering build for the group

### Requirement: Mutation correlation preserves log disclosure boundaries

Added log fields SHALL use a fixed allowlist of operation or outcome values, canonical resource identifiers and committed queue metadata. REST responses, MCP tool output and build histories SHALL keep their existing public contracts.

#### Scenario: Submitted content and credentials stay private

- **WHEN** an entry mutation carries draft values, a title, credentials, an idempotency key or an acknowledgment receipt
- **THEN** correlation metadata excludes those inputs, request bodies, tool arguments, query strings and raw error details on success, replay and failure

### Requirement: Schedule operations are session-only on both runtimes

Node and Worker SHALL expose the three entry schedule methods and the schedule list through the same versioned application. All responses, including errors, SHALL carry `Cache-Control: no-store`. Both reads SHALL require a browser session with `content:read`. PUT and DELETE, including replays, SHALL require a session with `content:publish` and the existing browser mutation origin and CSRF protections. Bearer credentials SHALL have no cookie fallback. No new import or MCP operation SHALL be granted.

#### Scenario: A session is missing
- **WHEN** a client without a valid session requests a schedule or list
- **THEN** the API returns 401 with `WWW-Authenticate: Session realm="lace"` and no protected information

#### Scenario: Credentials are constrained
- **WHEN** an editor or viewer attempts a mutation, a Bearer client presents even a valid session cookie on any schedule route, or a mutation has an untrusted origin
- **THEN** the API returns 403 without schedule disclosure, replay or mutation

### Requirement: Schedule handlers preserve committed decisions and replay order

After authentication, authorization and shape validation, the API SHALL use the existing management command with the session actor, entry and canonical input. It SHALL recognize the latest matching key before mutable admission checks. Identical retries SHALL return the current committed state. Changed operation or canonical input under that actor's latest key for the entry SHALL conflict. Stale commands SHALL NOT overwrite successors. Production compositions SHALL keep intake disabled until deployment activation. Reads, authorized replay and cancellation SHALL remain available independently of intake.

#### Scenario: A publisher schedules an update for live content
- **WHEN** a publisher confirms a valid saved draft at a strictly future instant with enabled intake
- **THEN** PUT and reload show the committed pending appointment and version while the entry ETag, public reads, build export and build work stay unchanged

#### Scenario: Admission fails
- **WHEN** a fresh PUT with current observations requests now or earlier, lacks consent, or fails saved draft, route or dependency validation with intake enabled
- **THEN** the API returns 422 and preserves all previous work and content

#### Scenario: Intake is unavailable
- **WHEN** a publisher submits a valid new or replacement PUT with current observations in the paused composition
- **THEN** the API returns 503 and GET still reports disabled intake and the unchanged record or absence

#### Scenario: Two tabs race
- **WHEN** two publishers submit valid replacements with different times for the same pending version
- **THEN** one PUT returns 200, the other returns 409 and both readers can GET the winning appointment

#### Scenario: A save overtakes admission
- **WHEN** a draft save invalidates the reviewed revision before PUT commits
- **THEN** PUT returns 409 and leaves the previous schedule unchanged

#### Scenario: Keys are local to the actor and entry
- **WHEN** B replaces A's appointment using the same key text with the current version, or A uses that text for a different entry
- **THEN** each request is evaluated as a new command and cannot replay A's previous response

#### Scenario: The original acknowledgement was lost
- **WHEN** the same actor retries an accepted PUT after processing and intake pause, supplying the original revision through an equivalent strong tag
- **THEN** the API returns 200 with the current receipt despite the elapsed time and creates no appointment or build
- **AND** changing the time or using DELETE under that same key returns 409

#### Scenario: Cancellation supersedes the original PUT
- **WHEN** a cancellation commits, its identical retry arrives, then the original PUT is retried
- **THEN** DELETE replay returns the same cancelled result and the superseded PUT returns 409 without recreating work

#### Scenario: Publication beats cancellation
- **WHEN** the controlled processor commits publication before DELETE can cancel the observed pending version
- **THEN** DELETE returns 409 and GET identifies the completed publication with its revision and target version, leaving it live

### Requirement: The API description covers the schedule surface

Generated and live OpenAPI SHALL describe all four mounted operations even during intake pause, with session-only security, applicable path, body, query and header constraints, response variants and enforced errors. Schedule registration SHALL leave existing entry, public and delegated contracts intact.

#### Scenario: A client inspects the paused API
- **WHEN** a client reads OpenAPI on either runtime before intake activation
- **THEN** both mutations require the key, PUT describes revision alternatives and unavailable intake, DELETE describes cancellation, and list documentation includes the two views, limit bounds and cursor errors
