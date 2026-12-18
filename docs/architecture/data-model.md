# Data model

Part of the [Lace architecture](README.md).

## 9. Content data model

The Drizzle schema in `packages/db/src/schema/*.ts` and the checked-in
migrations define every table, column and index; this section states what they
must guarantee
([sqlite-schema-and-migrations](../../openspec/specs/sqlite-schema-and-migrations/spec.md)).
Primary IDs are application-generated sortable string IDs such as ULIDs.
Timestamps are UTC Unix milliseconds in the database and ISO 8601 strings in
REST responses. Binary media never live in the database. Every model shares
the content tables ([ADR 0026](../adr/0026-code-defined-models-two-snapshots.md)); a block type never gets its own table or columns.

### 9.1 Content models

`content_models` holds each configured model's `key`, `kind` (`page`,
`collection` or `global`), label, configuration version and sync hashes.

- The live Drizzle schema generates the `kind` CHECK from the descriptor keys.
  A new kind requires a versioned table rebuild for SQLite and D1 that
  preserves model rows, their referencing entries and foreign-key actions.
  Released migration SQL and snapshots retain the constraints of their
  versions. [ADR 0010](../adr/0010-global-models.md)
- `key` is a stable programmatic identifier. Labels may change freely; renaming
  a key is a migration, not a display-name edit.
- `structure_json` is the canonical structure as of the last successful sync,
  valid only while `structure_json_hash` equals `structure_hash`. It is sync
  metadata, never an authoritative copy of the configuration.
- `public_projection_hash` records the public-projection identity and
  `public_projection_source_hash` the full `projection_hash` it was computed
  for. A mismatched source invalidates the public baseline, including after an
  older binary changes the full projection during a rollback. Sync writes both
  alongside the structure baseline in the shared final configuration-sync
  plan, which also defines model creation, updates, renames and safe removal
  ([collection-query-options](../../openspec/specs/collection-query-options/spec.md)).

### 9.2 Content entries

`content_entries` holds each entry's `model_key`, `singleton_key`, draft and
published snapshot pointers, creator and timestamps.

- `draft_snapshot_id` is nullable in SQL only to break the insertion cycle with
  the first snapshot. Entry creation inserts the entry and its draft snapshot
  and assigns the pointer atomically; a committed entry without a draft is
  invalid. `published_snapshot_id` stays `NULL` until the first publication.
  The final configuration-sync plan creates the initial draft and pointer
  atomically with a new page or global model. New collections start empty.
- The API sets `singleton_key = 1` for pages and globals and `NULL` for
  collection entries. Because SQLite allows many `NULL`s in a unique index, the
  partial unique index `content_entries_singleton_idx` on `model_key`
  `WHERE singleton_key = 1` enforces one entry per page or global model. The
  application still validates cardinality; the index is the final guarantee.

Trash is entry membership. An active entry has no deletion metadata. A retained
collection entry has a deletion time, actor ID, move sequence and optional
deadline. It keeps its original entry ID and sole draft with saved authorship,
fields, SEO, block keys and order. The publication pointer, published snapshot
and route are removed. A forward migration starts all existing entries active
and preserves their revisions and public state.

Move and restore each advance the draft revision, distinguishing separate
moves even when the timestamps match. A site-wide membership counter advances
on each move, restore or purge. Each move records its new counter value as
the sequence for bounded enumeration of a reviewed Empty trash selection.

Each entry may own one private `entry_publication_schedules` row, removed
by cascade on physical deletion. It records a unique appointment, independent
version, scheduler ID, requested time and latest command identity. Pending
work holds eligibility times and lease counters. Completion keeps the actual
time and outcome, including revision and public version where applicable.
No foreign key ties attribution or receipts to disposable accounts or snapshots.

### 9.3 Content snapshots

`content_snapshots` holds an entry's draft and published versions. System
fields used for identity, routing, concurrency or common queries (`revision`,
`slug`, `title`, `updated_by`) are relational columns.

- `fields_json` holds model fields, including composite objects and lists, as
  plain JSON without item envelopes or value tables
  ([ADR 0013](../adr/0013-bounded-composite-fields.md)).
- `seo_json` holds the normalized SEO group (§8), or `NULL`; an all-empty group
  is never stored. Save, publication, revert and duplication copy it
  ([ADR 0011](../adr/0011-seo-system-group.md)).
- A published snapshot holds the published projection of conditional fields
  (§8): fields, block data and media and internal-link references omit hidden
  targets, while the draft keeps them
  ([conditional-fields](../../openspec/specs/conditional-fields/spec.md)).

The draft is mutable. Editors cannot change a published snapshot: only the
publish use case replaces it and only the unpublish use case removes it (§10).
Configuration synchronization may rewrite its stored fields and blocks for a
classified schema change (§8). A shared final plan commits field and reference
rewrites, baselines and any public version increment and build request together.
Resumable block migration units commit before this final plan (§4.7,
[ADR 0007](../adr/0007-schema-evolution-during-sync.md)). Reverting a draft
sets the published snapshot's `revision` to the new draft revision without
changing its content, so a draft equal to its publication is derived as
published ([ADR 0008](../adr/0008-entry-lifecycle-commands.md)).

Holding both snapshots duplicates text intentionally; it fits the D1 free-plan
limit because binaries are excluded, and pages are split into block rows.

Content and media retain their original actor IDs without a foreign key to an
account or profile. The security-owned `content_actor_profiles` table is keyed
by actor ID and contains only the current display name and validated Lace role
(§14). Reads use it for attribution. Missing or blank names resolve to
`System` for `system:` IDs and `Unknown user` otherwise; missing roles resolve
to `viewer`. Profile changes leave snapshots, public versions and build work
unchanged.

### 9.4 Content blocks

`content_blocks` holds a snapshot's blocks, keyed by `(snapshot_id, block_key)`
and indexed by `(snapshot_id, position)`.

- `block_key` is stable across draft and published copies, so a snapshot is
  copied with one `INSERT ... SELECT` without new per-row IDs.
- The block envelope ([ADR 0012](../adr/0012-block-envelope.md)) stores
  presentation values outside the data: optional `anchor` and `class_name`, a
  `hidden` flag and the declared `settings_json` (§11) with defaults applied.
  Every block copy (publish, revert, duplicate) and write (save, sync
  migration) carries these columns on both runtimes; a block without them
  reads as visible, without anchor or class, with `{}` settings
  ([content-domain-rules](../../openspec/specs/content-domain-rules/spec.md)).
- Block data, including bounded groups and lists, stays JSON validated by the
  block registry. Composite data does not expand the settings allowlist.

### 9.5 Block ordering and nesting

- Blocks form one flat top-level list ([ADR 0026](../adr/0026-code-defined-models-two-snapshots.md)). A block may hold bounded
  nested data in `data_json`; parent/child block trees are out of scope.
- Positions are sparse integers (`1000`, `2000`, ...). An insertion normally
  changes only the inserted block; positions are normalized when no safe gap
  remains ([content-domain-rules](../../openspec/specs/content-domain-rules/spec.md)).
- An anchor is unique within an entry, hidden blocks included: validation
  rejects a repeat (`duplicate_block_anchor`) and a partial unique index on
  `(snapshot_id, anchor)` enforces it, so draft and published copies share
  anchors. Saves delete and reinsert draft block rows, so swaps never collide.

All draft mutations are atomic at snapshot scope: a successful mutation
replaces the fields and the complete ordered block list, increments
`revision` exactly once and updates `updated_at` and `updated_by`. Block rows
never change while the revision does not; optimistic concurrency and the D1
publication batch depend on this
([ADR 0002](../adr/0002-d1-batches-and-node-transactions.md)).

Entry creation, guarded duplication and complete-draft save use shared ordered
SQLite write plans. Their admission checks the relevant model, source and draft
revision and active media in the same atomic unit as the writes. A typed guard
miss leaves the entry and its block, media and link projections unchanged.

### 9.6 Published routes

`published_routes` maps each public `path` (primary key) to its entry and
published snapshot, guaranteeing unique paths and direct lookup by URL. A page
path is fixed by its model; a collection path comes from the model route and
the published slug, so a draft slug change does not move it. Globals never own
a route: their publication writes no row, so by-path reads, collection lists
and the export's `entries` never contain them; they are read by model key
(§12, [ADR 0010](../adr/0010-global-models.md)).

### 9.7 Media

`media` holds one metadata row per stored object: a unique opaque
`storage_key`, binary-derived MIME type, displayed `width` and `height` (after
EXIF orientation, recorded by every upload), descriptive metadata, `status`
(`active`, `deleting`, `delete_failed`) and a reserved `metadata_json` that is
always `'{}'`. Content stores `mediaId` references; storage URLs may be derived
or signed and are never database identity
([media-use-cases](../../openspec/specs/media-use-cases/spec.md)).

- Tags live in `media_tags (media_id, tag)`, cascading with the media row. They
  are admin-only (never in public content, the build export or MCP) and never
  count as usage. Create, tag replacement and final deletion persist them
  atomically with the metadata. A tags-only update advances `updatedAt`
  without changing the published version or build work; combined edits follow
  the descriptive-metadata rule.
- Every upload records the SHA-256 of its stored bytes (64 lowercase hex
  characters), indexed but not unique
  and never changed; items uploaded before hashing existed keep `NULL`. Admin
  DTOs carry it and admin lists filter `active` items by it for import
  deduplication; public DTOs and the build export never do.

`content_media_references`, keyed by `(snapshot_id, source_key, field_path)`
and indexed by `media_id` for bounded deletion checks, projects the media IDs
held in validated JSON
([ADR 0003](../adr/0003-media-reference-projection-and-deletion.md)).

- `source_key` is `$fields`, `$seo` (with `field_path` `image`) or the stable
  block key; block keys never start with `$`. Root scalar paths are field keys;
  nested ones are RFC 6901 pointers relative to the source, such as
  `/images/0/image`
  ([content-use-cases](../../openspec/specs/content-use-cases/spec.md)).
- A draft save rebuilds the draft's complete projection in the same atomic
  mutation, including after reorders and removals. Publication copies it with
  `INSERT ... SELECT`; lifecycle copies keep paths and remap duplicated block
  source keys.
- Media referenced only by hidden values stay protected but are excluded from
  public delivery. Only `active` media may be selected.

Shared `db` write plans define media creation, edits, deletion requests and
lease-guarded deletion outcomes for both runtimes. Metadata, hashes and tags
commit together; object upload and idempotent deletion remain external effects.

Upload writes the object first. Cleanup after a metadata failure requires a
settled write that did not commit and an authoritative check that the object key
has no owner. A response can fail while reading an already committed item. In
that case the active row, tags, hash and exact object bytes remain available.
An unresolved write leaves the object in place because a matching row may
already exist or the write may still commit. Diagnostics identify the unresolved
outcome using the opaque key. [Media creation contract](../../openspec/specs/media-use-cases/spec.md#requirement-object-and-metadata-creation-preserve-a-recoverable-boundary)

Once the original and active metadata are committed, the CMS schedules a
background thumbnail attempt independently of the upload response. An authorized
read can create a missing derivative from the original, including for legacy
items without a hash. The private bucket holds one static WebP per media ID and
recipe version. Its longest edge is at most 320 pixels and its body at most
96 KiB. The recipe preserves display orientation, aspect ratio and transparency
and avoids cropping and upscaling. GIF thumbnails use the first display frame.
Stored bytes, format and dimensions are reusable by CMS callers across sessions
and views. This adds no SQL field or change to publication.

The projection is the only source of media usage: an entry uses an item when
its current draft or current published snapshot references it in an entry
field, a block field or its SEO image. Retained drafts, including hidden block
locations, count toward usage and protect the objects. Readers without Trash
access receive the total with retained owner details redacted.

`alt`, `caption` and `focalPoint` are stored once per item and shared by every
usage; the database enforces their lengths, the 0–1 coordinate range and that
both coordinates are set or both `NULL`. Updates edit only `active` items under
optimistic concurrency on `updatedAt`. Metadata is global and goes live on the
next build: when a current published snapshot references the item, the same
atomic mutation increments `published_state.version` and enqueues or coalesces
a `media_metadata` build, without rewriting published snapshots or requiring
republication. Draft-only usage changes neither. The effective alt text is the
usage-level alt, then the item's `alt`, then an empty string; missing alt text
never blocks publication ([ADR 0009](../adr/0009-media-metadata.md)).

Deletion is asynchronous and recoverable
([ADR 0003](../adr/0003-media-reference-projection-and-deletion.md)). The
delete use case refuses a referenced item with `MEDIA_IN_USE` (HTTP `409`); for
an unreferenced item it sets `deleting` and writes a `media.delete.requested`
outbox event atomically. The dispatcher deletes the thumbnail first, then the
original, and finalizes the metadata row after both deletes succeed or confirm
absence. Terminal failures set `delete_failed` and stay retryable. Thumbnail
generation rechecks active status around persistence. A bounded scan that
persists its progress reconciles late derivative writes for confirmed absent or
inactive owners and defers cleanup when ownership is uncertain.

Draft detachment admits up to 50 distinct entry IDs and revisions from the
current reference projection. Any published use blocks admission. A retained
use blocks admission, each subsequent step and finish. Each
confirmed draft is a separate atomic save with live media, usage and revision
guards. Replaying a step after its reference disappeared acknowledges it without
advancing the revision. Published snapshots stay immutable. Finish checks all
current references and atomically queues deletion. Committed edits survive a
conflict on another draft. An unused item can queue deletion at admission.

The default limit is 10 MiB and the initial allowlist is JPEG, PNG, WebP, GIF
and AVIF. Deployment configuration may narrow both but cannot expand them
without a corresponding validator. SVG is excluded because safely sanitizing
active XML is out of scope. The server verifies the binary format, never the
multipart content type or filename, and stores a generated object key, never a
user path. Every format is verified by walking its complete container without
decoding pixels. A GIF's recorded dimensions are its logical screen, to which
the dimension and pixel limits apply. Admin detail previews and public binary
reads deliver the original GIF bytes, preserving animation
([cloudflare-media-storage](../../openspec/specs/cloudflare-media-storage/spec.md)).

### 9.8 Outbox and site builds

`publication_groups` and `publication_group_items` fix the submitting actor, collection,
request fingerprint and confirmed member revisions at admission. Rows retain
their order, title, outcome and bounded diagnostic after entry or account
deletion. Indexed due work and fenced leases allow recovery. Successful
member rows carry the open build obligation until group closure records the
covering event and target version. Completed results and replay keys expire
together after seven days.

`outbox_events` holds durable asynchronous work with nullable lease fields
`locked_at` and `locked_by`. `site_builds` holds one row per build request,
including the optional `published_snapshot_id` of the initiating publication.
`@lacecms/contracts/outbox` defines the identities and version 1 payloads of
`site.build.requested` and `media.delete.requested`. Their existing persisted
type and JSON layout identify version 1. Reads tolerate extra fields and the
legacy omissions of a build snapshot ID or media requester.

A dispatcher claims only an available, unprocessed row whose lease is absent or
expired, through a conditional write; the lease prevents duplicate dispatch yet
allows recovery after a terminated Worker or container. Leases last 60 seconds;
retries use full-jitter exponential backoff from 5 seconds, capped at 15
minutes, with 8 total attempts
([outbox-dispatch](../../openspec/specs/outbox-dispatch/spec.md)). A terminal
failure marks the event processed, keeps `last_error` and marks its media or
build aggregate failed; an explicit admin retry creates a fresh event.
A failed payload validation retires the observed eligible event with one
failed attempt and a closed reason. It leaves any related aggregate and
external storage unchanged.

`site_builds.status` is a closed enum; `accepted`, `succeeded`, `failed`,
`cancelled` and `unknown` are terminal
([site-build-dispatch](../../openspec/specs/site-build-dispatch/spec.md)).

- `succeeded` requires proof: the VPS release switched or the tracked provider
  deploy stage succeeded. Untracked provider acceptance ends as `accepted`.
- A tracked deployment stays `running` with its `provider_build_id` after its
  outbox event completes, and ends only through a completion naming that build
  and provider ID. Tracking starts at that completion, so processed events of
  `running` builds are kept; provider backoff never uses the outbox budget
  ([cloudflare-pages-deployment-tracking](../../openspec/specs/cloudflare-pages-deployment-tracking/spec.md)).
- Terminal rows are never reopened; administrator retry from `failed`,
  `cancelled`, `unknown` or `accepted` creates a new request.
- The site's current version is the highest `target_version` among `succeeded`
  builds. `target_version` is authoritative when requests are coalesced.
- `provider_*` fields (stage, last check, next due check) are internal
  tracking state, never provider responses or credentials.

The site output settings `LACE_BUILD_SITE_URL` and `LACE_SITE_INDEXING` reach
every site build unchanged from the deployment environment, never from a build
request ([fixed-command-vps-builder](../../openspec/specs/fixed-command-vps-builder/spec.md)).
The API uses `LACE_BUILD_SITE_URL` only for "Open on site";
`LACE_SITE_INDEXING` exists only for site builds.

The singleton `published_state` row (`singleton_key = 1`) holds the global
`version`, which every public-output change increments in the same atomic
mutation and which supplies the build-export ETag and build target versions
without hashing the export. Aligning a published `revision` during a draft
revert is not a public-output change: no renderer, SDK or build reads it.

`idempotency_records`, keyed by `(scope, key)`, stores the request hash and
recorded response until `expires_at`, 24 hours after the request. For
publication and unpublication, `scope` includes the actor and entry ID. A live
record replays for the same request hash and is an idempotency conflict for
different input; an expired record is absent, and a committed retry replaces
it atomically. Keys are 8–128 printable ASCII characters. Maintenance deletes
at most 20 expired rows per call with one shared statement (Worker: every
third scheduled run, within 50 D1 queries). The key is optional for direct API
clients; the admin UI always sends one and reuses it when retrying.

Site builds are coalesced, with a 5-second debounce from the most recent
request. At most one unprocessed, unlocked `site.build.requested` event exists,
enforced by the partial unique index `outbox_pending_site_build_idx` on `type`
where `processed_at` and `locked_at` are `NULL`. A standalone public change or
a group closing with newly published or removed snapshots creates that
event or extends its deadline, through `INSERT OR IGNORE` and a guarded update
of the unlocked row. A claimed event is never modified; later publications
create the next event, allowing at most one redundant build around a claim race
and never skipping published state. Media-deletion events are never coalesced.
Use cases supply registered event requests with their mutation commands;
persistence retains admission, guards and atomic enqueue. A public-state
increment is a separate write and does not implicitly enqueue work. Shared
`db` plans compile every event write through `enqueueEvents`. It validates
the request fields before execution. The atomic SQL fills the build
target version (zero without a state row) and any valid pending retry source.
An explicit retry source takes precedence, coalescing keeps the pending ID and
attempt count, and a claimed payload remains unchanged. Media deletion and
retry each insert a distinct event available at the request time.

### 9.9 Referential actions

- Physical purge of a collection entry is restricted to the exact retained
  revision after guarded manual confirmation or a due cleanup check. It
  cascades to the draft, schedule and owned projections and preserves incoming entry
  IDs, media objects and durable group results.
- Deleting a snapshot cascades to its blocks and media-reference rows.
- Entry snapshot pointers use `ON DELETE SET NULL` to avoid a deletion cycle;
  application invariants still require a committed draft.
- A model with entries and a referenced media row cannot be deleted.
- `content_entries.model_key` uses `ON UPDATE CASCADE`, so an explicit
  `renamedFrom` sync changes the model key atomically.
- Preview generation identities and media dependency IDs can outlive the
  source rows. Preview handoffs and sessions cascade with the parent Lace
  session.
- Foreign-key enforcement is enabled on every Node SQLite connection and
  verified in D1 contract tests.

### 9.10 Table diagram

Every Drizzle table in `packages/db/src/schema/` by schema file, with its `PK`
and `FK` columns; relations run from the referencing table and are labelled
with its foreign-key columns. `tests/architecture-document.test.mjs` fails when
this diagram and the schema disagree.

```mermaid
erDiagram
  %% content.ts
  content_models {
    text key PK
  }
  content_entries {
    text id PK
    text model_key FK
    text draft_snapshot_id FK
    text published_snapshot_id FK
  }
  content_snapshots {
    text id PK
    text entry_id FK
  }
  content_blocks {
    text snapshot_id PK, FK
    text block_key PK
  }
  %% publication-schedules.ts
  entry_publication_schedules {
    text entry_id PK, FK
  }
  %% publication.ts
  published_routes {
    text path PK
    text entry_id FK
    text snapshot_id FK
  }
  published_state {
    integer singleton_key PK
  }
  %% media.ts
  media {
    text id PK
  }
  media_tags {
    text media_id PK, FK
    text tag PK
  }
  content_media_references {
    text snapshot_id PK, FK
    text source_key PK
    text field_path PK
    text media_id FK
  }
  %% links.ts
  content_entry_link_references {
    text snapshot_id PK, FK
    text source_key PK
    text area PK
    text field_path PK
  }
  content_link_state {
    integer singleton_key PK
  }
  %% outbox.ts
  outbox_events {
    text id PK
  }
  %% builds.ts
  site_builds {
    text id PK
    text published_snapshot_id FK
  }
  %% publication-groups.ts
  publication_groups {
    text id PK
  }
  publication_group_items {
    text group_id PK, FK
    text entry_id PK
  }
  %% entry-trash.ts
  entry_trash_state {
    integer singleton_key PK
  }
  %% entry-trash-reviews.ts
  entry_trash_reviews {
    text id PK
  }
  entry_trash_review_items {
    text review_id PK, FK
    text entry_id PK
  }
  entry_trash_review_sources {
    text review_id PK, FK
    text target_entry_id PK, FK
    text kind PK
    text source_entry_id PK
    text phase PK
  }
  %% entry-trash-groups.ts
  entry_trash_groups {
    text id PK
    text review_id FK
  }
  entry_trash_group_items {
    text group_id PK, FK
    text entry_id PK
  }
  %% operations.ts
  mutation_guards {
    text token PK
  }
  idempotency_records {
    text scope PK
    text key PK
  }
  %% security.ts
  setup_tokens {
    text token_hash PK
  }
  api_tokens {
    text id PK
  }
  rate_limit_buckets {
    text bucket_key PK
  }
  installation_state {
    integer singleton_key PK
  }
  invitations {
    text id PK
  }
  password_reset_tokens {
    text token_hash PK
    text user_id FK
  }
  %% auth.ts
  content_actor_profiles {
    text actor_id PK
    text display_name
    text role
  }
  user {
    text id PK
  }
  session {
    text id PK
    text user_id FK
  }
  account {
    text id PK
    text user_id FK
  }
  verification {
    text id PK
  }
  %% oauth.ts
  oauth_clients {
    text id PK
    text user_id FK
  }
  oauth_resources {
    text id PK
  }
  oauth_client_resources {
    text id PK
    text client_id FK
    text resource_id FK
  }
  oauth_refresh_tokens {
    text id PK
    text client_id FK
    text session_id FK
    text user_id FK
  }
  oauth_access_tokens {
    text id PK
    text client_id FK
    text session_id FK
    text user_id FK
    text refresh_id FK
  }
  oauth_consents {
    text id PK
    text client_id FK
    text user_id FK
  }
  oauth_client_assertions {
    text id PK
  }
  oauth_user_authority {
    text user_id PK, FK
  }
  oauth_grants {
    text id PK
    text user_id FK
    text client_id FK
  }
  oauth_issuances {
    text id PK
    text grant_id FK
  }
  oauth_token_bindings {
    text kind PK
    text provider_id PK
    text grant_id FK
    text issuance_id FK
  }
  %% preview.ts
  preview_generations {
    text id PK
    text entry_id
  }
  preview_current {
    text entry_id PK, FK
    text generation_id FK
  }
  preview_execution_slot {
    integer singleton_key PK
    text generation_id FK
  }
  preview_targets {
    text generation_id PK, FK
  }
  preview_target_blocks {
    text generation_id PK, FK
    text block_key PK
  }
  preview_media_dependencies {
    text generation_id PK, FK
    text media_id PK
  }
  preview_runner_credentials {
    text generation_id PK, FK
  }
  preview_handoffs {
    text id PK
    text generation_id FK
    text session_id FK
  }
  preview_sessions {
    text token_hash PK
    text session_id FK
  }
  preview_capture_state {
    integer singleton_key PK
  }
  content_entries }o--|| content_models : "model_key"
  content_entries }o--o| content_snapshots : "draft_snapshot_id"
  content_entries }o--o| content_snapshots : "published_snapshot_id"
  content_snapshots }o--|| content_entries : "entry_id"
  content_blocks }o--|| content_snapshots : "snapshot_id"
  entry_publication_schedules |o--|| content_entries : "entry_id"
  published_routes }o--|| content_entries : "entry_id"
  published_routes }o--|| content_snapshots : "snapshot_id"
  media_tags }o--|| media : "media_id"
  content_media_references }o--|| content_snapshots : "snapshot_id"
  content_media_references }o--|| media : "media_id"
  content_entry_link_references }o--|| content_snapshots : "snapshot_id"
  site_builds }o--o| content_snapshots : "published_snapshot_id"
  publication_group_items }o--|| publication_groups : "group_id"
  entry_trash_review_items }o--|| entry_trash_reviews : "review_id"
  entry_trash_review_sources }o--|| entry_trash_review_items : "review_id, target_entry_id"
  entry_trash_groups }o--o| entry_trash_reviews : "review_id"
  entry_trash_group_items }o--|| entry_trash_groups : "group_id"
  password_reset_tokens }o--|| user : "user_id"
  session }o--|| user : "user_id"
  account }o--|| user : "user_id"
  oauth_clients }o--o| user : "user_id"
  oauth_client_resources }o--|| oauth_clients : "client_id"
  oauth_client_resources }o--|| oauth_resources : "resource_id"
  oauth_refresh_tokens }o--|| oauth_clients : "client_id"
  oauth_refresh_tokens }o--o| session : "session_id"
  oauth_refresh_tokens }o--|| user : "user_id"
  oauth_access_tokens }o--|| oauth_clients : "client_id"
  oauth_access_tokens }o--o| session : "session_id"
  oauth_access_tokens }o--o| user : "user_id"
  oauth_access_tokens }o--o| oauth_refresh_tokens : "refresh_id"
  oauth_consents }o--|| oauth_clients : "client_id"
  oauth_consents }o--o| user : "user_id"
  oauth_user_authority |o--|| user : "user_id"
  oauth_grants }o--|| user : "user_id"
  oauth_grants }o--|| oauth_clients : "client_id"
  oauth_issuances }o--|| oauth_grants : "grant_id"
  oauth_token_bindings }o--|| oauth_grants : "grant_id"
  oauth_token_bindings }o--|| oauth_issuances : "issuance_id"
  preview_current |o--|| preview_generations : "entry_id, generation_id"
  preview_execution_slot |o--|| preview_generations : "generation_id"
  preview_targets |o--|| preview_generations : "generation_id"
  preview_target_blocks }o--|| preview_targets : "generation_id"
  preview_media_dependencies }o--|| preview_generations : "generation_id"
  preview_runner_credentials |o--|| preview_generations : "generation_id"
  preview_handoffs }o--|| preview_generations : "generation_id"
  preview_handoffs }o--o| session : "session_id"
  preview_sessions }o--|| session : "session_id"
```
