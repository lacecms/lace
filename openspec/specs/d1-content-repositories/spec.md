# d1-content-repositories Specification

## Purpose
Defines how the Cloudflare D1 persistence adapter provides the same content,
media, outbox, and site-build contracts as Node SQLite using only prepared
statements and atomic batches.

## Requirements

### Requirement: D1 adapter implements the portable persistence ports
The Cloudflare platform SHALL provide a D1 content repository implementing the
same portable content-entry read and command, public-content read, configuration
synchronization state and apply, media command/read/list/catalog/deletion
dispatch, dispatcher lease, and site-build command/read/dispatch contracts as
the Node SQLite adapter. It SHALL return portable application values and stable
domain error codes, never D1 row or driver types. It SHALL depend only on a
structural D1 database binding and runtime-neutral packages, and SHALL NOT
import Node built-ins, a Node SQLite driver, an S3 client, filesystem APIs, or
secret material.

#### Scenario: Same inputs give the same observable result
- **WHEN** the same sequence of repository calls runs against migrated Node
  SQLite and migrated local D1
- **THEN** both return equal portable values and the same success or stable
  error code for every call

#### Scenario: Worker bundle stays runtime-neutral
- **WHEN** the D1 adapter's source dependencies are verified
- **THEN** it imports only architecture-permitted public package entry points
  and no Node-only module

### Requirement: D1 multi-statement mutations are single guarded batches
Every D1 mutation that changes more than one row SHALL execute as exactly one
atomic `batch()` of prepared statements. D1 SHALL use the batch as the atomic
unit for the entire logical mutation, without emulating an interactive
transaction. A mutation's precondition SHALL be evaluated inside the batch by
its first statement. Every later write SHALL depend on the guard so a false
precondition makes the batch a persistent no-op. Shared entry write plans
SHALL read any diagnostics needed to classify a false guard in the same
batch. The adapter SHALL inspect the guard's
affected-row count and classify a zero-row result as the operation's stable
conflict, replay or invalid-state outcome. A statement error SHALL roll back
every statement of the batch.

#### Scenario: Concurrent saves at one revision
- **WHEN** two complete-draft saves supply the same expected revision
  concurrently
- **THEN** exactly one save commits and advances the revision once, and the
  other returns the revision conflict leaving the winner's fields, blocks, and
  media references intact

#### Scenario: A failing later statement rolls back the batch
- **WHEN** a statement after the guard fails inside a draft save, publication,
  deletion, or synchronization batch
- **THEN** no row changed by an earlier statement of that batch remains changed

### Requirement: D1 publication uses a guarded snapshot insert
D1 publication SHALL admit the shared plan in a single atomic batch. Admission
SHALL require that the entry still points to the validated draft at the
expected revision, delivered internal links are valid, no live idempotency
record exists for the supplied scope and key, and any candidate route is
unowned or already owned by the entry. The plan SHALL insert the publication
with an `INSERT ... SELECT` from the guarded draft. Block, media and link
projections, route replacement, published pointer update, published-state
increment, standalone build enqueue or coalescing (group row completion for a group member), optional idempotency record and
removal of every other non-draft snapshot of the entry SHALL depend on
successful admission and insertion of the new snapshot.

A guard miss SHALL produce a typed outcome, giving the live idempotent
result precedence over revision and validation conflicts. A stale revision
SHALL take precedence over invalid delivered internal links. A route owned
by another entry SHALL return `CONTENT_ROUTE_CONFLICT` without relying on a
database uniqueness error. The route uniqueness constraint SHALL still
protect stored data.

#### Scenario: Route conflict rolls back publication
- **WHEN** publication resolves to a public path owned by another entry
- **THEN** the adapter returns `CONTENT_ROUTE_CONFLICT`, no new snapshot exists,
  and both entries' routes, published pointers, the published-state version,
  and pending build work are unchanged

#### Scenario: Concurrent idempotent publication commits once
- **WHEN** two publications with the same actor, entry, idempotency key, and
  fingerprint run concurrently
- **THEN** one commits a single snapshot and build event, and the other returns
  the replayed result without another snapshot, version increment, or event

#### Scenario: An interrupted grouped batch recovers
- **WHEN** a group row result cannot be recorded after the guarded snapshot insert, or an expired claimant races its successor
- **THEN** the unsuccessful batch leaves no partial publication, and only the current claimant can commit the snapshot and row result

### Requirement: D1 draft writes respect statement and invocation budgets
The D1 adapter SHALL bind at most 100 parameters in any statement and SHALL
chunk complete-draft block and media-reference inserts into multi-row
statements within that bound while keeping all chunks in the save's single
atomic batch. It SHALL reject a draft with more than 200 blocks or more than
200 media references before sending any statement. A create or complete-draft
save at those caps, including reloading the saved aggregate, SHALL issue no
more than 50 D1 queries. Set-based reads keyed by identifier lists SHALL chunk
to the same bound-parameter limit.

#### Scenario: Maximum draft saves atomically
- **WHEN** a complete draft with 200 blocks and 200 media references is saved
- **THEN** every block and reference is stored, the revision advances once, no
  statement binds more than 100 parameters, and the call issues at most 50
  queries

#### Scenario: Oversized draft is rejected
- **WHEN** a draft supplies 201 blocks or 201 media references
- **THEN** the adapter rejects it with the stable invalid-state failure and
  sends no write statement

#### Scenario: Unavailable media rolls back a chunked save
- **WHEN** a reference in the last chunk names media that is missing or not
  active
- **THEN** the batch fails and the draft's previous fields, blocks, references,
  and revision remain

### Requirement: D1 build claims and outcomes use guarded batches
The D1 adapter SHALL claim site-build work and create or recover its build row as `running` in the same batch as the outbox lease, using a guarded update that succeeds only from `pending` or `running` and keeps the original start time. A claim SHALL return at most 10 site-build leases per call, whatever larger valid limit is requested, so that its four guarded statements per claim stay within the mutation statement budget; the unreturned events SHALL stay claimable by a later call. An unprocessed event whose build row is already terminal SHALL be completed in that batch without being returned for dispatch. Every outcome SHALL be one guarded batch requiring the same live lease and a `running` build row, and SHALL record retry (`pending`), `failed`, `succeeded`, `accepted`, or tracked `running` together with the event. Tracked completion SHALL be guarded by build ID, provider ID, `running` status, and a completed event, and SHALL be idempotent for the same outcome. Results SHALL match the Node adapter for every transition.

#### Scenario: Batch claim marks running
- **WHEN** the scheduled Worker claims an available build event
- **THEN** the lease and the `running` build row with its start time are committed together

#### Scenario: Stale Worker records after reclaim
- **WHEN** an expired claim is recovered by another invocation and the stale invocation records acceptance
- **THEN** the batch changes nothing and the recovered build remains `running`

#### Scenario: Tracked completion after restart
- **WHEN** a new Worker invocation completes a tracked build with its provider ID
- **THEN** only that build becomes terminal, and a repeated identical completion is a no-op

#### Scenario: Many recoverable builds stay within the statement budget
- **WHEN** more than ten site-build events with expired leases are available and a claim requests 50
- **THEN** the claim returns ten leases in one batch within the statement budget and a later claim returns the rest

### Requirement: D1 tracking checks use guarded leases
The D1 adapter SHALL select due tracked builds (`running`, provider ID present, next check due, outbox event completed) in next-check order and lease them in one batch with updates guarded by build ID, provider ID, `running`, and the selected next-check value, returning only rows whose update changed one row together with the event completion time as tracking start and the last successful check time. Check records and completions SHALL be single guarded statements, and results SHALL match the Node adapter.

#### Scenario: Two invocations claim the same check
- **WHEN** two Worker invocations claim due tracking checks at the same time
- **THEN** each due build is returned to at most one of them until its check lease expires

### Requirement: D1 configuration synchronization evolves content in one guarded batch
The D1 adapter SHALL provide the same bounded snapshot scan as the Node adapter
using read-only statements within D1's bound-parameter limit. Its
synchronization apply SHALL evaluate the stored model summary, including
baseline presence and snapshot fingerprints, as the guard of one atomic batch,
and SHALL perform every identity change, structure baseline write, hinted
field rename, field removal, block-type removal with its media-reference
maintenance, default backfill, page-singleton creation, published-state
advancement and build coalescing as later statements of that batch conditional
on the guard, in the same order as the Node adapter. Each rename, removal and
backfill SHALL be a fixed number of set-based statements per model field or
block type, independent of the number of snapshots. A false guard SHALL leave
the database unchanged and SHALL be reported as a stale plan.

#### Scenario: Same evolution result on both runtimes
- **WHEN** the same populated model gains an optional field, a required field
  without a default, a required field with a default, a relaxed constraint and
  a newly allowed block type on Node SQLite and on local D1
- **THEN** both runtimes report the same plan, store the same baseline, and
  return equal drafts and published snapshots after apply

#### Scenario: Same hinted rewrite result on both runtimes
- **WHEN** the same populated model renames a field, removes a media field and
  disallows a used block type through hints on Node SQLite and on local D1
- **THEN** both runtimes report the same plan and return equal drafts,
  published snapshots, blocks and media usage after apply

#### Scenario: Stale D1 synchronization batch is a no-op
- **WHEN** a draft of the scanned model is saved between planning and the D1
  apply batch
- **THEN** the guard statement affects no row, no baseline, snapshot, block,
  media-reference, public state or outbox row changes, and the adapter reports
  a stale plan

### Requirement: D1 block migrations use bounded reads and budgeted guarded batches
The D1 adapter SHALL provide the same block-migration entry scan as the Node
adapter, using read-only statements within D1's bound-parameter limit. Its
block-migration write SHALL perform the same row changes as the Node adapter.
It SHALL pack whole entry units into atomic guarded batches that stay within
D1's per-batch statement budget and bound-parameter limit. Each batch SHALL
start with the guard of every unit it contains, and every later write SHALL be
conditional on all guards of the batch holding. When one entry's unit does not fit in one batch,
the adapter SHALL write its published snapshot in one batch and then its draft
in a following batch, each guarded on its own conditions. No snapshot's writes
SHALL span batches. A false guard SHALL leave that batch's rows unchanged,
SHALL be reported as a stale migration, and SHALL stop later batches. Batches
committed earlier SHALL remain committed.

#### Scenario: Same migration result on both runtimes
- **WHEN** the same populated model migrates a block type from version 1 to
  version 3 on Node SQLite and on local D1
- **THEN** both runtimes report the same plan and migrated counts and return
  equal drafts, published snapshots, blocks, revisions and media usage after
  apply

#### Scenario: Large entry stays within the batch budget
- **WHEN** an entry's draft and published snapshot each hold the maximum number
  of blocks and every block is migrated
- **THEN** every submitted batch stays within the statement budget, the
  published snapshot is committed before the draft, and the final state equals
  the Node result

#### Scenario: Stale D1 migration batch is a no-op
- **WHEN** a draft of an entry in a batch is saved between the migration scan
  and the batch
- **THEN** the batch changes no row and the adapter reports a stale migration

### Requirement: D1 entry lifecycle commands use guarded batches
D1 unpublication, draft revert, and guarded duplicate creation SHALL each
execute as one guarded `batch()`. The unpublication guard SHALL require that the
entry's published pointer equals the expected snapshot identity and, when an
idempotency key is supplied, that no record exists for its scope and key; route
removal, pointer clearing, snapshot deletion, published-state increment,
build-event enqueue or coalescing, and the idempotency record SHALL be
conditional on that guard. The revert guard SHALL require the expected draft
revision and published snapshot identity; block and media-reference
replacement and both snapshot updates SHALL be conditional on it. A duplicate
creation guard SHALL require the source entry's draft at the expected revision;
the entry, snapshot, block, and media-reference inserts SHALL be conditional on
it. A zero-row guard SHALL be classified after the batch: an unpublication
returns the stored idempotent result when one exists, `CONTENT_NOT_PUBLISHED`
when the entry has no publication, and `CONTENT_REVISION_CONFLICT` otherwise; a
revert returns `CONTENT_NOT_PUBLISHED` or `CONTENT_REVISION_CONFLICT` by the
same rule; a duplicate creation returns `CONTENT_REVISION_CONFLICT`, or the
invalid-state failure when the source no longer exists.

#### Scenario: Concurrent unpublications commit once
- **WHEN** two unpublications of the same publication without an idempotency key
  run concurrently
- **THEN** one commits a single version increment and build request, and the
  other returns `CONTENT_NOT_PUBLISHED`

#### Scenario: A failing statement rolls back a revert
- **WHEN** a statement after the guard fails inside a revert batch
- **THEN** the draft's fields, blocks, media references, and both revisions are
  unchanged

### Requirement: D1 media metadata updates use one guarded batch
D1 media metadata updates SHALL execute as one guarded `batch()`. The guard
SHALL require that the item exists, is `active`, and has the expected
`updated_at`. The row update SHALL be conditional on the guard. The
published-content version increment and the build-event enqueue or
coalescing SHALL be conditional on the guard and on a reference from a current
published snapshot, evaluated inside the same batch. A zero-row guard SHALL be
classified after the batch with the same rule as Node: `CONTENT_INVALID_STATE`
for an existing item that is not `active`, and `MEDIA_UPDATE_CONFLICT`
otherwise.

#### Scenario: Concurrent edits commit once
- **WHEN** two metadata updates with the same expected `updated_at` run
  concurrently on an item used by a publication
- **THEN** one commits its values with a single version increment and build
  request, and the other fails with `MEDIA_UPDATE_CONFLICT`

#### Scenario: A failing statement rolls back the update
- **WHEN** a statement after the guard fails inside a metadata update batch
- **THEN** the metadata, `updated_at`, the published-content version and build
  work are unchanged

### Requirement: D1 build-export pages use bounded batched reads
The D1 adapter SHALL read a build-export page with at most two D1 batches and
at most twelve read statements in total, independent of the number of entries,
blocks, globals and media on the page:

1. The first batch SHALL read the published-state version and the candidate
   routed entries after the cursor, with each candidate's stored JSON size.
2. The second batch SHALL read the published-state version again, then the
   page's snapshots, visible blocks and delivered media through path-range
   predicates, and, on the first page, the published globals with their
   snapshots, blocks and media, plus range-scoped reference manifests for routed entries and first-page globals.

Statements SHALL bind at most 100 parameters and SHALL NOT use identifier
lists that grow with page size. The page fails with
`BUILD_EXPORT_VERSION_CHANGED` in either of these cases:

- the version read in either batch differs from the cursor's version;
- on a first page, the two batches observe different versions.

Including build-token verification, a page request SHALL stay within the
Workers Free limit of 50 D1 queries per invocation.

The two additional statements SHALL read only the page's delivered reference
locations through indexed snapshot/path ranges, never per-source or per-target
queries. Manifest JSON SHALL count toward page size/CPU/memory accounting and
hidden locations SHALL be excluded. The complete request SHALL remain within
the 50-statement invocation budget including auth/version checks.

#### Scenario: A full page stays within the statement budget
- **WHEN** a page holds 100 entries with 200 blocks and 200 media references
  each, and the first page also holds globals
- **THEN** the adapter issues at most two batches with at most twelve read
  statements, and the complete HTTP page request issues at most 50 D1 queries

#### Scenario: A publication lands between the two batches
- **WHEN** the published-state version changes after the first batch and
  before the second
- **THEN** the page fails with `BUILD_EXPORT_VERSION_CHANGED` and no mixed
  page is returned

#### Scenario: Reference-heavy first page
- **WHEN** every returned entry/global has 200 delivered references
- **THEN** the adapter stays within two read batches and twelve read statements without page-sized identifier bind lists or target lookups

### Requirement: Reference operations have bounded indexed execution
Internal-reference mutations SHALL use the existing guarded atomic-batch model,
at most 100 bound parameters per statement, at most 40 mutation statements per
batch and at most 50 total D1 statements per HTTP invocation including auth and
preflight reads. Mutation writes and reference-target validation SHALL be
set-based with bounded JSON rowsets/chunks, not one statement per occurrence.
Impact/status reads SHALL avoid full content JSON scans; impact pages SHALL use
at most five content read statements and status batches of 200 IDs at most two.
The search picker SHALL use indexed title-prefix ranges with bounded keyset
pages. Reference-only dependency revision updates SHALL use one graph-wide
revision update per atomic mutation; unrelated content-only saves SHALL not
update it. Conservative invalidation of impact receipts after an unrelated
reference-graph change SHALL be permitted and explained to the user.

#### Scenario: Maximum supported aggregate
- **WHEN** a valid source has maximum blocks, media references and 200 internal references
- **THEN** its save/publication/revert/duplicate stays within the mutation and invocation statement budgets without truncating links or weakening atomicity

#### Scenario: A title edit has no reference write amplification
- **WHEN** a draft's title changes with identical outgoing reference tuples
- **THEN** reference rows and the graph revision receive no writes

#### Scenario: Indexed incoming lookup
- **WHEN** impact is queried for one target amid many unrelated entries
- **THEN** EXPLAIN QUERY PLAN confirms an indexed target lookup and primary/indexed joins without scanning all source content JSON

#### Scenario: Too large or stale request
- **WHEN** a request exceeds the declared occurrence limit or its graph receipt is stale
- **THEN** it fails before partial writes; no pagination/chunk boundary permits a half-applied lifecycle operation

### Requirement: D1 media tag operations are guarded and bounded
D1 SHALL replace an item's tags inside the existing guarded metadata-update
`batch()`: deleting the item's tag rows and inserting the new set SHALL be
conditional on the same guard as the row update, so a zero-row guard leaves
tags unchanged. An upload SHALL store its tags in the same batch as the new
metadata row. Final media metadata removal SHALL delete the item's tag rows in
its guarded batch, independent of foreign-key enforcement. A filtered media
list page SHALL use one indexed query per page plus the existing usage and
uploader reads, and a tag catalog page SHALL use one indexed aggregate query,
both within the existing D1 statement and invocation budgets and with
parameter counts bounded by the five-tag filter and 20-tag item limits.

#### Scenario: Concurrent tag edits commit once
- **WHEN** two updates with the same expected `updated_at` replace the tags of one item concurrently
- **THEN** exactly one tag set is stored and the other update fails with `MEDIA_UPDATE_CONFLICT`

#### Scenario: Filtered lists stay within budgets
- **WHEN** the D1 budget suite lists a 500-item library filtered by five tags and reads the tag catalog
- **THEN** each page stays within the recorded statement and invocation budgets

### Requirement: Detaching media fits each full Worker invocation

The Worker SHALL complete each admission, single-entry step, finish, replay and refusal within 50 D1 statements per authenticated invocation, 40 statements per mutation batch and 100 bound parameters per statement. Accounting SHALL include session resolution, admission and mutation guards, response reads, diagnostics and all D1 work registered with `waitUntil` by that request. An eligible maximum-size draft SHALL fit in one entry step. A limit exception or error-driven partial commit SHALL NOT serve as continuation.

#### Scenario: One through fifty using entries finish under budget
- **WHEN** identical authenticated HTTP scenarios run on Node/SQLite and Worker/local D1 with 1, 2 and 50 actual distinct draft-only entries
- **THEN** each reaches a single committed deletion event, with one revision increment per changed draft, and each Worker request individually meets all three ceilings

#### Scenario: The fifty-first using entry is rejected before writes
- **WHEN** 51 distinct entries in migrated storage use the media and the client requests admission or directly addresses one of those drafts
- **THEN** both runtimes refuse the request before the first draft mutation, retain active media and queue no deletion, and the Worker request meets all three ceilings

#### Scenario: A large single draft and a busy finish fit the same ceilings
- **WHEN** one step detaches from a valid 200-block, 200-media-reference draft with mixed link and entry-reference projections, and finish wakes the dispatcher with other due media and build work
- **THEN** the entry save and the entire finish invocation each meet all three ceilings, and remaining draft values and reference projections are correct
