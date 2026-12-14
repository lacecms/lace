# site-build-dispatch Specification

## Purpose

Defines durable site-build requests, observable build lifecycles, and administrator recovery of failed builds across supported runtimes.

## Requirements

### Requirement: Site-build requests coalesce before claim
The system SHALL enqueue publication, manual and retry requests through the
same durable `site.build.requested` outbox event. Any other mutation that
requests a site build SHALL use that same path. Requests before claim SHALL
use a 5-second debounce from the most recent request and target the latest
published-state version read inside the atomic enqueue, after any increment
by the producer. The target SHALL be zero when no published-state row exists.
A request after claim SHALL create or coalesce the next pending event without
changing the claimed target. Coalescing SHALL retain the pending event's ID
and attempts and any valid retry source unless the new request supplies its
own explicit retry source. If the pending payload is malformed JSON, a valid
new request SHALL replace it and SHALL carry only its own retry source.

#### Scenario: Rapid publications coalesce
- **WHEN** several publications commit within five seconds before a build event is claimed
- **THEN** one pending event targets the newest published-state version and becomes available five seconds after the last request

#### Scenario: Publication follows a claim
- **WHEN** a publication commits after an event is claimed
- **THEN** its version is retained in a distinct pending event and the claimed build's target remains fixed

#### Scenario: Retry is followed by another build request
- **WHEN** a publication or manual request coalesces into pending retry work
- **THEN** the pending event keeps its ID, attempts and retry source while
  its target and deadline reflect the latest request

#### Scenario: An explicit retry replaces pending retry lineage
- **WHEN** an administrator retries a different eligible build before the
  pending event is claimed
- **THEN** the pending event and queue receipt use the latest target and the
  pending payload names the explicitly retried build

#### Scenario: Valid new request replaces unusable pending JSON
- **WHEN** a valid build request coalesces into an unclaimed event whose
  stored payload is malformed JSON
- **THEN** the same event ID carries a valid payload targeting the committed
  version, and only an explicitly supplied retry source is present

### Requirement: Use cases explicitly request site builds

The portable mutation command SHALL carry a `site.build.requested` event
request from the application whenever the operation requests a build:

- Standalone publish, unpublish and deletion of a published collection entry SHALL
  supply reason `publication`, the acting principal's ID and the operation time.
  Publication SHALL name the new snapshot, including for route-less
  entries. Unpublication and published deletion SHALL name the snapshot
  they are removing. Deletion of a draft-only entry SHALL supply no build
  request.
- A change to media alt text, caption or focal point SHALL supply a
  conditional request with reason `media_metadata`, the editing actor,
  the effective metadata update time and a null snapshot. The write SHALL
  increment the published-state version and enqueue the event only if a
  current published snapshot references the media at the time of the
  guarded write. Tag-only edits and unchanged submissions SHALL supply no
  build request.
- Configuration synchronization SHALL supply one request with reason
  `configuration_sync`, actor `system:content-sync`, the final apply time
  and a null snapshot when the reviewed final plan advances public state.
  The request SHALL take effect only in the revalidated final mutation.
  Preview, resumable migration units, no-op apply, baseline-only apply
  and other applies with no public effect SHALL enqueue no build work.
- An administrator's manual build request SHALL supply reason `manual`,
  and an explicit retry SHALL supply reason `retry` and the selected
  build ID as retry source. Both SHALL use the requester and request time
  and a null snapshot. Neither SHALL increment the published-state version.

For grouped publication and grouped moves to Trash, each successful row that changes public content SHALL increment the public version and durably record its obligation through the row result. Only group closure with at least one such obligation SHALL request its build, with reason `publication`, the submitting actor, finalization time and a null snapshot.

Each admitted operation that advances public state outside grouped publication or grouped moves to Trash SHALL increment it once
and enqueue or coalesce its supplied build event in the same atomic write.
The event and any queued result SHALL use the target selected by that write
under the existing coalescing rules.

#### Scenario: Content lifecycle commands supply a snapshot-specific build request

- **WHEN** an authorized standalone publication, unpublication or deletion of a
  published entry commits
- **THEN** the pending request records the operation's actor, time, reason
  and new or removed snapshot as specified above, with the version that
  mutation committed

#### Scenario: A publication changes media reachability before a metadata write

- **WHEN** a descriptive metadata edit is prepared and a publication or
  unpublication adds the first or removes the last current published
  reference before the guarded media write
- **THEN** the edit commits one version increment and build request only
  if a current published reference exists at the write, and otherwise
  reports no build queued

#### Scenario: A synchronization becomes stale before its final mutation

- **WHEN** a public-changing sync supplies a build request and its final
  revalidation or write guard fails
- **THEN** it commits neither a final public version increment nor a build
  insert or coalesce

#### Scenario: An explicit build request reads the current version

- **WHEN** an administrator requests a build or retries an eligible one
- **THEN** the queue receipt and event use the published-state version at
  enqueue, including zero before the first publication, without adding
  a version increment

#### Scenario: An ordinary draft change produces no build work

- **WHEN** an entry is created, duplicated, saved, reverted or deleted
  with no change to the current public projection
- **THEN** the command commits no version increment, build event or
  build coalesce

#### Scenario: One request covers the completed group
- **WHEN** the last outstanding row finishes and at least one row was published
- **THEN** group closure and a single logical publication build request at the current public version commit together using the existing coalescing rules, and repeated finalization makes no request

#### Scenario: No group member changed public content
- **WHEN** every row failed or was already current
- **THEN** closure commits without requesting or postponing a build

#### Scenario: A mixed group removes two publications
- **WHEN** two publications and three drafts move, another row fails and delivery is repeated after closure
- **THEN** the public version advances twice, closure requests one covering build at the current version and no duplicate request occurs

#### Scenario: Recovery and erasure have no public side effects
- **WHEN** writers restore, purge or empty Trash or a scheduled cleanup commits
- **THEN** the public version, pending build deadlines and build queue stay unchanged

### Requirement: Claimed builds have a durable lifecycle
The system SHALL atomically claim an event and create or recover exactly one build row for that event with its target version, reason, requester, and request time, and SHALL mark it `running` with its start time at claim on every runtime. An expired lease SHALL recover the same build row through a guarded `running → running` claim, or a `pending → running` claim after a retryable failure, so no row stays orphaned. Builds SHALL transition `pending → running` at claim; `running → pending` with a sanitized error for a retryable failure; `running → succeeded` for proven synchronous success; `running → failed` for terminal failure; `running → accepted` for untracked provider acceptance; and, for a tracked provider deployment, stay `running` until it ends in `succeeded`, `failed`, `cancelled`, or `unknown`. Failed triggers SHALL be retried with sanitized errors and SHALL become terminal after eight total attempts. Stale lease results SHALL not change a recovered claim. Coalescing, debounce, retry schedule, lease duration and renewal SHALL remain unchanged.

#### Scenario: Claim starts the build
- **WHEN** a dispatcher claims an available build event on Node SQLite or D1
- **THEN** its build row is `running` with a start time before the trigger is invoked

#### Scenario: Terminated build is reclaimed
- **WHEN** the process running a claimed build terminates and its lease expires
- **THEN** a later claim recovers the same `running` row through a guarded update, keeps the original start time, and the stale claim can no longer record a result

#### Scenario: Trigger accepts untracked work
- **WHEN** a claimed trigger reports provider acceptance, with or without a provider ID, without tracking
- **THEN** the build becomes terminal `accepted` with completion time and any provider ID, and its event cannot be claimed again

#### Scenario: Trigger accepts asynchronous work
- **WHEN** a claimed trigger reports a provider deployment ID that the runtime tracks
- **THEN** the build stays `running` with that provider ID, its event is completed, and it is not claimed again by build dispatch

#### Scenario: Trigger finishes synchronously
- **WHEN** a claimed trigger reports synchronous proven success
- **THEN** the build becomes succeeded with completion time and the event cannot be claimed again

#### Scenario: Trigger fails before terminal attempt
- **WHEN** a trigger fails while retry attempts remain
- **THEN** the event is rescheduled and the same build row returns to `pending` with sanitized failure information

#### Scenario: Failure reaches attempt limit
- **WHEN** the eighth attempt fails
- **THEN** the event stops being claimable and the build becomes failed with completion time and sanitized error

### Requirement: Administrators may request and retry builds
Only an administrator SHALL be able to request a build or retry a build. Retry SHALL be accepted only from the terminal statuses `failed`, `cancelled`, `unknown`, and `accepted`. These commands SHALL return durable queue receipt information, including the current target version and whether work coalesced. Retry SHALL use the latest published-state version and record the retried build as its source; retrying a missing, `pending`, `running`, or `succeeded` build SHALL be rejected without enqueueing work. No command SHALL expose a shell command, filesystem path, or environment override.

#### Scenario: Administrator requests a build
- **WHEN** an administrator requests a build while another unclaimed event exists
- **THEN** the request coalesces into that event and returns its current target version

#### Scenario: Administrator retries a failed build after newer publication
- **WHEN** an administrator retries a failed build after the published-state version has advanced
- **THEN** the queued target is the current version and the retry source identifies the failed build

#### Scenario: Administrator retries an accepted, cancelled, or unknown build
- **WHEN** an administrator retries a build whose status is `accepted`, `cancelled`, or `unknown`
- **THEN** a new build request is queued with that build as its source and the original row is unchanged

#### Scenario: Retry of a non-retryable build
- **WHEN** an administrator retries a `pending`, `running`, `succeeded`, or missing build
- **THEN** the request is rejected and no event or build is changed

#### Scenario: Restricted actor requests a build
- **WHEN** an editor, viewer, or anonymous caller requests or retries a build
- **THEN** authorization is denied and no event or build is changed

### Requirement: Node dispatch invokes the private fixed-command builder
The Node/VPS site-build trigger SHALL send only the build ID and target version to the private builder with the dedicated secret, map its synchronous success or sanitized failure to the existing durable build lifecycle, and treat unavailable or malformed builder responses as retryable trigger failure. It SHALL accept the existing reason-only failure response and the additive bounded optional `path` field, preserve recognized builder reasons, discard unsafe optional paths, and reject unknown reasons, extra fields, inconsistent status/summary and responses exceeding 1024 UTF-8 bytes. Cloudflare SHALL use its own trigger adapter under the same application port and diagnostic/persistence rules.

#### Scenario: Builder succeeds
- **WHEN** the builder reports success for a dispatched build
- **THEN** the dispatcher may record synchronous success for that build

#### Scenario: Builder is unavailable
- **WHEN** the builder cannot be reached or returns an invalid response
- **THEN** the dispatcher records a sanitized `trigger_unavailable` failure and leaves publication committed

#### Scenario: Old builder response
- **WHEN** a builder returns its valid existing `source_invalid`, `install_failed`, `build_failed` or `version_changed` response without `path`
- **THEN** the specific reason is preserved and no path is inferred

### Requirement: Long synchronous builds retain their claim
While the Node/VPS builder call is in progress, the dispatcher SHALL renew its existing 60-second lease before expiry. Renewal SHALL be conditional on the same claim still owning the event; a lost claim SHALL not be revived or allowed to record a stale result.

#### Scenario: Build exceeds one lease interval
- **WHEN** a builder call lasts longer than 60 seconds and lease renewals succeed
- **THEN** its synchronous result can still be recorded against the original build row

#### Scenario: Claim is lost
- **WHEN** a renewal finds the event claimed by another worker or already completed
- **THEN** the stale dispatcher cannot mark that build as succeeded

### Requirement: A sequential dispatcher owns the build at trigger time

The production VPS poller SHALL claim at most one eligible site-build event per poll and SHALL claim it only when ready to invoke the builder. On every runtime a sequential dispatcher SHALL invoke the external trigger only under a current, unexpired lease for that event. If a lease has waited behind another trigger, the dispatcher SHALL conditionally confirm ownership in durable storage immediately before using it. An expired, refused or unconfirmed lease SHALL cause no trigger call, outcome write, retry charge or rescheduling by that dispatcher for that event. Existing expiry recovery and renewal of an in-flight build SHALL continue to apply.

#### Scenario: A restarted VPS dispatcher finds two due builds

- **WHEN** two distinct builds are due after restart and the first builder call lasts over 60 seconds with successful lease renewals
- **THEN** while the first call is in progress the poller holds only its lease and has not claimed or started the second build
- **AND** with one healthy poller and both triggers returning success, each build ID reaches the builder exactly once, both durable rows become `succeeded`, and their outbox events are completed
- **AND** a subsequent poll invokes neither build again

#### Scenario: Another worker takes the next build

- **WHEN** one VPS poller is executing the first build and a peer claims and completes the second eligible event
- **THEN** the peer records the second outcome under its own lease and the first poller never invokes the second build after it finishes the first

#### Scenario: A caller dispatches several claims sequentially

- **WHEN** a later claim in a bounded pass has waited for the preceding trigger and durable storage confirms it still owns an unexpired lease
- **THEN** the dispatcher can invoke the trigger for that build and record the result under that lease
- **AND** if ownership has expired, passed to a peer, or cannot be confirmed because the check fails, that dispatcher skips the external call and leaves recovery to the normal claim path

#### Scenario: The owner crashes before calling the builder

- **WHEN** a dispatcher acquires a build lease and stops before the external call, and a replacement dispatcher polls before and again after expiry
- **THEN** the outstanding lease excludes the replacement before expiry, and the replacement can reclaim the same build ID and execute it after expiry
- **AND** the old lease cannot start the build when its holder resumes or record an outcome against the recovered claim

### Requirement: Authenticated actors can inspect build history
Authenticated admin, editor, and viewer actors SHALL be able to read bounded newest-first site-build history and individual build detail. Each record SHALL include reason, one of the seven statuses, target version, requester, request/start/completion times when applicable, provider ID when applicable, and only sanitized error text. Read operations SHALL not change build state. Only administrators SHALL retain request and retry permissions.

#### Scenario: Builds exist
- **WHEN** an authenticated actor requests build history or a known build detail
- **THEN** the response contains persisted lifecycle data in newest-first history order and does not expose secrets or raw command output

#### Scenario: Unknown build
- **WHEN** an authenticated actor requests a missing build ID
- **THEN** the service returns not found without changing the queue

#### Scenario: Anonymous reader
- **WHEN** an unauthenticated caller requests build history
- **THEN** access is denied

### Requirement: Known build failures retain bounded diagnostics across persistence
The closed site-build failure vocabulary SHALL be `source_invalid`, `source_symlink`, `source_unreadable`, `source_missing`, `source_special_file`, `install_failed`, `build_failed`, `version_changed`, `trigger_unavailable`, `build_timeout`, `invalid_build_event`, and `provider_failed`. Known reasons SHALL be preserved through trigger, dispatch, durable build failure and authenticated history/detail. Unknown reasons SHALL become `provider_failed`, with no associated path. Optional source paths SHALL be validated against the builder diagnostic contract at each trust boundary and SHALL be absent for non-source reasons. Invalid optional paths SHALL be discarded while preserving a recognized reason. SQLite and D1 SHALL preserve identical diagnostics and SHALL continue reading legacy reason-only errors; malformed stored diagnostics SHALL safely fall back without revealing their original contents. Outbox failure text and structured logs SHALL contain the closed reason and build/event correlation only, never raw responses, errors or subprocess output.

#### Scenario: Recognized builder failure survives dispatch
- **WHEN** a builder fails with `source_symlink` and path `src/components/linked.astro`
- **THEN** dispatch persists that reason and path in the same claimed failure update and both history and detail return them instead of `provider_failed`

#### Scenario: Failure awaits retry or exhausts attempts
- **WHEN** a recognized source failure occurs before the attempt limit or on the eighth attempt
- **THEN** the same diagnostics are readable respectively on the existing pending build or terminal failed build, preserving the current retry schedule

#### Scenario: Old or malformed stored error
- **WHEN** either runtime reads a legacy `install_failed` error or malformed/unknown structured error
- **THEN** the legacy row returns `install_failed` without a path and the malformed/unknown row returns only `provider_failed`

#### Scenario: Path attempts to leak a configured location
- **WHEN** a trigger or stored diagnostic supplies a recognized source reason and an absolute, escaping, excluded or overlong path
- **THEN** the recognized reason remains available but no path or raw value reaches persistence output or authenticated DTOs

#### Scenario: Claim ownership changes
- **WHEN** a stale dispatcher tries to record a result after its claim is recovered
- **THEN** it changes neither the recovered lifecycle nor its diagnostics

#### Scenario: Retry succeeds
- **WHEN** corrected source builds successfully on the retained claim or a new administrator retry
- **THEN** success carries no stale failure diagnostic and the original failed row remains unchanged when a new retry row was created

### Requirement: Site-build statuses state only what is proven
Every site build SHALL have exactly one of seven statuses: `pending` (queued, debounced, waiting for a retry, or not yet claimed), `running` (Lace is executing the build or tracking an accepted provider deployment), `accepted` (a provider accepted the request and its outcome is not tracked), `succeeded` (publication proven: the self-hosted release switched or a tracked provider deploy stage succeeded), `failed` (proven failure: attempts exhausted, builder failure, or tracked provider build/deploy failure), `cancelled` (the provider cancelled or skipped the deployment), or `unknown` (tracking stopped without proof). `accepted`, `succeeded`, `failed`, `cancelled`, and `unknown` SHALL be terminal. A successful provider response without a tracked deployment SHALL NOT become `succeeded`. The site's current version SHALL be the highest target version among `succeeded` builds; no other status SHALL advance it. A late provider result SHALL NOT change a terminal build, including `unknown`.

#### Scenario: Hook acceptance is not publication
- **WHEN** a deploy hook accepts a build with or without a provider deployment ID and no tracking is configured
- **THEN** the build becomes terminal `accepted`, keeps any provider ID, and does not change the site's current version

#### Scenario: Current version follows proven publications only
- **WHEN** history contains `succeeded` target 3, `accepted` target 5, and `unknown` target 6
- **THEN** the site's current version is 3

#### Scenario: Late result after unknown
- **WHEN** a provider result arrives for a tracked build already recorded as `unknown`
- **THEN** the build remains `unknown` and its completion time and diagnostics are unchanged

### Requirement: Tracked provider deployments end in an exact proven outcome
When a trigger reports a provider deployment that the runtime will track, the build SHALL stay `running` with that provider ID after its outbox event is completed, and SHALL leave tracking only through a completion naming the same build and provider ID. Completion SHALL record `succeeded`, `failed`, `cancelled`, or `unknown` with a completion time, SHALL be idempotent for the same outcome, SHALL reject a different outcome for an already terminal build, and SHALL never change another build or a build still owned by a dispatcher claim. Without tracking, acceptance SHALL be recorded as `accepted` instead.

#### Scenario: Tracked deployment succeeds
- **WHEN** a tracked build with provider ID `dep-1` is completed as `succeeded` for `dep-1`
- **THEN** it becomes `succeeded` with a completion time and a repeated identical completion changes nothing

#### Scenario: Result names another deployment
- **WHEN** a completion for build A names provider ID `dep-2` while A tracks `dep-1`
- **THEN** it is rejected and neither A nor any build tracking `dep-2` changes

#### Scenario: Conflicting completion
- **WHEN** a tracked build already completed as `succeeded` receives `failed`
- **THEN** the completion is rejected and the build stays `succeeded`

### Requirement: Tracked builds record progress and closed reasons
While a tracked build is `running`, the runtime SHALL record the latest provider stage from a closed vocabulary (`queued`, `initialize`, `clone_repo`, `build`, `deploy`), the time of the last successful provider check, and the next due check, all guarded by build ID, provider ID, and `running` status. A tracked completion SHALL store a reason only from the vocabulary of its outcome: `failed` uses `provider_build_failed`, `provider_deploy_failed`, or `provider_failed` (any other value becomes `provider_failed`); `cancelled` uses `provider_cancelled` or `provider_skipped`; `unknown` uses `tracking_forbidden`, `tracking_not_found`, `tracking_rejected`, `tracking_timeout`, or `tracking_unconfigured`; any other reason for `cancelled` or `unknown` SHALL be stored as no reason. `succeeded` SHALL store no reason. Parallel tracked builds SHALL each be checked and completed only for their own provider ID, and a late or repeated result SHALL never change another build or a terminal one.

#### Scenario: Parallel tracked builds
- **WHEN** builds A (`dep-a`) and B (`dep-b`) are both tracked and Pages reports `dep-b` succeeded while `dep-a` is still building
- **THEN** B becomes `succeeded`, A stays `running` with stage `build`, and neither record carries the other's data

#### Scenario: Unknown with a foreign reason
- **WHEN** a tracked build is completed as `unknown` with reason `provider_build_failed`
- **THEN** it is stored as `unknown` without a reason
