# media-use-cases Specification

## Purpose

Defines portable, security-conscious media upload validation and metadata
lifecycle behavior while keeping binary objects outside the content database.

## Requirements

### Requirement: Image upload accepts only verified bounded raster formats
The system SHALL accept uploads no larger than 10 MiB only when their binary
content is exactly one well-formed JPEG, PNG, GIF, WebP, or AVIF image. It SHALL
derive the MIME type from the validated binary format rather than a filename or
caller-supplied header; reject SVG, empty or truncated inputs, malformed image
containers, polyglot/trailing executable content, and every other MIME type.
It SHALL sanitize a display filename to a non-empty safe text value and generate
an opaque, unique storage key that does not disclose that filename. The system
SHALL reject an image wider or taller than 12,000 pixels or containing more
than 100,000,000 total pixels. Every accepted upload SHALL record a positive
integer width and height, measured after the image's embedded orientation is
applied, so the recorded dimensions are the dimensions at which the image is
displayed. A GIF's recorded dimensions SHALL be its logical screen width and
height; an animated GIF SHALL be accepted as one image without decoding its
frames.

#### Scenario: A valid verified image is accepted
- **WHEN** an authenticated writer uploads a complete 10 MiB-or-smaller JPEG,
  PNG, GIF, WebP, or AVIF whose decoded dimensions are within the configured limits
- **THEN** the upload is accepted with the binary-derived MIME type, sanitized
  display filename, opaque storage key, and recorded image dimensions

#### Scenario: A rotated photo records display dimensions
- **WHEN** a writer uploads a JPEG whose stored pixels are 400 wide and 200
  high and whose EXIF orientation rotates it by 90 degrees
- **THEN** the created media records width 200 and height 400

#### Scenario: Filename or MIME spoofing cannot bypass validation
- **WHEN** an upload claims an allowed MIME type or extension but its bytes are
  SVG, another format, malformed, empty, truncated, or polyglot content
- **THEN** the upload is rejected before object storage or metadata persistence

#### Scenario: An oversized image is rejected
- **WHEN** an otherwise valid image exceeds the byte limit, either per-side
  dimension limit, or total pixel limit
- **THEN** the upload is rejected without storing an object or metadata row

#### Scenario: An animated GIF is accepted
- **WHEN** a writer uploads a complete 3 MiB animated GIF89a whose logical
  screen is 640 by 360 pixels
- **THEN** the created media has MIME type `image/gif`, width 640 and height
  360

#### Scenario: A GIF without its trailer is rejected
- **WHEN** a writer uploads GIF bytes whose final trailer byte is missing, or
  whose frame lies outside the logical screen
- **THEN** the upload is rejected with the stable invalid-media error and no
  object or metadata row exists

### Requirement: Object and metadata creation preserve a recoverable boundary
On Node and Cloudflare, the system SHALL write the verified binary to its
opaque key before committing an active media row. The row SHALL contain the
media identity, opaque storage key, sanitized display filename, binary-derived
MIME type, byte size, image dimensions, actor and timestamps. The hash and any
normalized tags SHALL commit atomically with the row. Binary bytes SHALL reside
only in object storage.

After a successful object write, a confirmed failure to commit the metadata for
this upload SHALL cause best-effort deletion of its unreferenced object and a
failed response. After the metadata commits, any failure to read the created
metadata or construct the response SHALL preserve the committed record and the
exact stored bytes. If the commit outcome is uncertain, the system SHALL check
authoritative metadata for the allocated media identity and object key before
any cleanup. It SHALL delete the object only when it can establish that the
create has finished without committing and that no media row owns the key. An
inconclusive check SHALL leave the object in place. Recovery SHALL NOT repeat
the upload or metadata insert.

An operational error SHALL identify confirmed creation failure or unresolved
outcome by a safe code and the opaque key. A failed cleanup attempt SHALL be
recorded separately. Diagnostics SHALL exclude uploaded bytes, caller secrets,
filenames and raw provider errors. Logging or cleanup failure SHALL NOT mask
the original operation failure.

#### Scenario: Object write precedes active metadata
- **WHEN** a verified upload completes successfully
- **THEN** the object exists before its active metadata becomes observable and
  the stored metadata contains no binary payload

#### Scenario: Metadata persistence fails after an object write
- **WHEN** storage accepts a verified object and the database rolls back the
  create, including a failure while inserting tags
- **THEN** no media row, tags or hash from the attempt remain, the system reports
  failure and records the opaque key, and successful cleanup removes the object

#### Scenario: Reading the result fails after commit
- **WHEN** the upload's row, tags and hash have committed and the repository's
  read of that row or the subsequent catalog read fails while producing the
  response
- **THEN** the request reports failure without deleting the object, and a later
  authorized read finds the active item with its tags, hash and byte-for-byte
  original image

#### Scenario: Commit acknowledgment is lost but metadata is found
- **WHEN** the create reports an uncertain outcome and reconciliation finds the
  allocated media identity with its object key
- **THEN** the request reports the original failure, leaves the row and file in
  place, and performs no second insert or object write

#### Scenario: Reconciliation confirms the write did not commit
- **WHEN** a write reports an uncertain outcome and an authoritative check
  establishes that it has finished, no row was committed for this upload and
  its object key is unreferenced
- **THEN** the request follows the confirmed-failure cleanup path and records the
  failure

#### Scenario: Reconciliation cannot establish the outcome
- **WHEN** reconciliation fails, finds inconsistent identity or ownership, or
  observes an absent row while the original write might still commit
- **THEN** the request reports failure, records the unresolved outcome and
  opaque key, and leaves the uploaded bytes untouched

#### Scenario: Cleanup itself fails after rollback
- **WHEN** the metadata transaction rolls back and object storage rejects
  deletion of the unreferenced upload
- **THEN** the database contains no media row or tags for the attempt, the file
  can remain in storage, and the operational evidence distinguishes the cleanup
  failure from the original write failure

### Requirement: Authorized media lifecycle operations are storage-neutral
The system SHALL provide transport-neutral create, list, get, delete-request,
and retry-delete media use cases. Create, delete-request, and retry-delete
SHALL require `media:write`; list and get SHALL require `content:read`.
List SHALL accept an optional filename search term, an optional MIME-type
filter, and a sort. The search term SHALL be trimmed, an empty term SHALL mean
no search, and a term longer than 200 characters SHALL be rejected before any
read. A search SHALL match filenames containing the term, case-insensitively
for ASCII letters. The type filter SHALL be one of the allowed image MIME
types. The sort SHALL be `createdAt`, `filename`, or `size`, ascending or
descending, defaulting to newest first. Each list, get, create, and deletion
result SHALL name its uploader with an ID and a display name, using `System`
for `system:` actors and `Unknown user` for an ID without a user record, and
SHALL carry the item's `usageCount`. Get SHALL also return the item's usage.
Delete-request and retry-delete SHALL operate on metadata lifecycle state and
MUST NOT synchronously delete the binary object; asynchronous deletion dispatch
remains responsible for removal. A delete-request or retry-delete for an item
that content still references SHALL fail with the stable `MEDIA_IN_USE` error;
any other ineligible item SHALL fail with `CONTENT_INVALID_STATE`. Results SHALL
be detached portable metadata and SHALL never expose an internal storage key to
transport consumers.

#### Scenario: A viewer can inspect but cannot mutate media
- **WHEN** a viewer lists or gets media and then requests an upload or deletion
- **THEN** the read returns portable metadata while each mutation fails with the
  stable authorization error before storage or persistence changes

#### Scenario: A deletion request is recoverable
- **WHEN** a writer requests deletion of an unreferenced active item or retries
  an item whose prior deletion has failed
- **THEN** the use case records the requested deletion lifecycle transition and
  returns its updated metadata without deleting the binary synchronously

#### Scenario: A referenced item is refused as in use
- **WHEN** a writer requests deletion or retries deletion of an item that an
  entry's draft or published snapshot references
- **THEN** the request fails with `MEDIA_IN_USE`, the item keeps its status,
  and no deletion work is queued

#### Scenario: An invalid list query is rejected before reading
- **WHEN** a caller lists media with a 201-character search term, an
  unsupported type, or an unsupported sort
- **THEN** the use case rejects the request and performs no media read

#### Scenario: The uploader is named without the users API
- **WHEN** a viewer lists media uploaded by an editor whose user record has the
  name `Ada`
- **THEN** each item names its uploader with that editor's ID and display name
  `Ada`

### Requirement: Authorized binary reads preserve media lifecycle boundaries
The system SHALL resolve a media binary only after the caller has selected an
active metadata record through an authorized admin read or a published-media
read. The binary-read result SHALL retain the verified media MIME type and
bounded byte stream while never exposing the storage key, bucket identity, or
storage credentials. A missing stored object for otherwise eligible metadata
SHALL be an operational failure, not an empty successful media result.

#### Scenario: An eligible media item is read
- **WHEN** an authorized caller requests the binary for active media selected by
  the applicable metadata boundary
- **THEN** the system returns its verified MIME type and object stream without
  revealing its internal object location

#### Scenario: Metadata and object storage disagree
- **WHEN** eligible active media has no corresponding object in storage
- **THEN** the binary read fails as an operational error and does not return an
  empty object as though it were the uploaded media

### Requirement: Active media has a bounded private thumbnail
An admin thumbnail read SHALL require the same active media eligibility and content read permission as an original admin preview, including for unpublished media. The original and its media identity SHALL be sufficient to derive a thumbnail for existing and new eligible items, including records without a stored SHA-256. Generation SHALL leave the original bytes, media metadata and publication state intact.

The resulting thumbnail SHALL be a single-frame WebP with a maximum longest edge of 320 pixels and a maximum body size of 96 KiB. Generation SHALL preserve display orientation, aspect ratio and transparency and SHALL avoid cropping and upscaling. Its input for a GIF SHALL be the first display frame, including its canvas and transparency. Thumbnail identity SHALL depend on the media item and thumbnail recipe, independent of the admin view, focal point and session. The stored derivative SHALL be reusable as an image source, with its media type and dimensions available to CMS callers.

The CMS SHALL schedule background generation after an upload's original and active media metadata are committed. The upload response SHALL be independent of derivative generation and persistence. An authorized read of an active item SHALL reuse its valid private stored thumbnail, or generate and persist one when the derivative is confirmed missing. The stored result SHALL survive an application restart without expiry while the source is active. Concurrent generation SHALL converge on one stored result for that media item and recipe. The runtime SHALL bound generation time, input, output, queued work and parallel work.

When a valid derivative cannot be generated, stored or read, the system SHALL report it as unavailable. It SHALL NOT substitute the original bytes or treat a storage read error as a confirmed miss. Derivative failures SHALL be independent of media upload, browsing metadata, original preview and publication.

#### Scenario: A successful upload prepares its thumbnail
- **WHEN** a supported image upload commits its original and media metadata
- **THEN** background generation prepares and stores its thumbnail independently of the upload response

#### Scenario: An upload's background attempt is interrupted
- **WHEN** an upload succeeds and background thumbnail generation stops before storing the result
- **THEN** the original remains available and a later authorized read creates and persists the missing derivative

#### Scenario: Existing unpublished media has no recorded hash
- **WHEN** a reader requests a thumbnail of active unpublished media uploaded before hashing was introduced
- **THEN** the runtime derives and stores the thumbnail from its private original without a data migration, upload or publish operation

#### Scenario: A large animated GIF is reduced to its first frame
- **WHEN** the runtime generates a thumbnail from a supported GIF whose second frame is visibly different from its first frame
- **THEN** the WebP shows the first frame, satisfies both size limits and contains no animation frames

#### Scenario: A stored thumbnail survives a runtime restart
- **WHEN** a reader requests an active item's previously stored thumbnail from a fresh runtime
- **THEN** the runtime serves the same derivative and validator without reopening or decoding the original or writing another derivative

#### Scenario: Parallel requests reach a bounded generator
- **WHEN** concurrent authorized requests and a background attempt find the same thumbnail missing
- **THEN** parallel and queued work stay within runtime limits, at most one derivative is stored, and successful callers receive the stored result

#### Scenario: Media becomes ineligible during generation
- **WHEN** a missing thumbnail starts generation and the item moves out of the active state before the result is returned
- **THEN** the read fails as ineligible and later requests cannot use the generated bytes

#### Scenario: A source exceeds the runtime transform capability
- **WHEN** a provider rejects a valid original or returns a derivative outside the declared bounds
- **THEN** the thumbnail is unavailable and an authorized reader can still request the verified original

### Requirement: Site builds can read thumbnails of currently published media
A verified build caller SHALL be able to read the same bounded derivative used in the admin when the media is active and eligible for the public original route. The use case SHALL check that eligibility before reading derivative storage or attempting generation and again before returning a successful result after asynchronous work. It SHALL reuse the existing stored bytes or recover a confirmed miss through the same bounded generation path. Draft-only, inactive, unreferenced and unknown media SHALL produce the same not-found outcome.

#### Scenario: A build reads an existing admin derivative
- **WHEN** a build asks for a currently published item whose thumbnail already exists
- **THEN** it receives the stored bytes and the lookup opens no original and performs no transformation

#### Scenario: A published legacy image has no derivative
- **WHEN** a build asks for a currently published media item with a confirmed missing thumbnail
- **THEN** it can create the same durable derivative as an admin read, and concurrent successful readers receive the stored winner

#### Scenario: The last published reference disappears during the read
- **WHEN** an item loses its last published reference after the read starts but before the final eligibility check
- **THEN** the build receives no thumbnail bytes even when generation succeeded and the media still exists as an active item

### Requirement: Media object deletion is asynchronously recoverable
The system SHALL process a requested media deletion only through durable
asynchronous dispatch. It SHALL idempotently delete the private original and
its stored thumbnail before removing the corresponding `deleting` metadata
record. Finalization SHALL require both deletions to succeed or the objects to
be confirmed absent. After the configured final failed attempt, it SHALL
retain the media as `delete_failed` with a sanitized diagnosable failure. An
authorized retry SHALL return it to the requested-deletion lifecycle only if it
remains unreferenced.

The system SHALL prevent thumbnail reads and new thumbnail generation
for inactive media and SHALL recover from a derivative write that settles after deletion
or loses its acknowledgment. A bounded, resumable reconciliation SHALL remove
late thumbnail objects for confirmed absent or inactive owners. Uncertain
ownership SHALL defer removal.

#### Scenario: Object deletion completes successfully
- **WHEN** a dispatcher processes an eligible deleting media item and object
  storage reports deletion success or absence for its original and thumbnail
- **THEN** both private objects are unreachable and its deleting metadata
  record and completed deletion event are removed atomically from future work

#### Scenario: Storage remains unavailable
- **WHEN** an eligible deleting media item reaches the configured final failed
  dispatch attempt because object storage remains unavailable
- **THEN** its metadata remains available to an authorized administrator as
  `delete_failed`, contains no raw storage error, and can be retried without
  synchronously deleting its objects

#### Scenario: A newly committed reference blocks finalization
- **WHEN** a media-deletion event is claimed and a valid content save commits a
  new reference before deletion metadata is finalized
- **THEN** the finalization does not remove the referenced metadata and the
  event remains recoverable or visible as a safe failure

#### Scenario: Thumbnail cleanup fails before the original is removed
- **WHEN** the dispatcher cannot delete the thumbnail for an eligible deleting item
- **THEN** the original and metadata remain, and a retry can complete both deletes

#### Scenario: An interrupted write creates a late derivative
- **WHEN** an in-flight thumbnail put settles after media deletion and the
  generating request has stopped
- **THEN** the derivative is inaccessible and subsequent reconciliation removes it

### Requirement: Media usage is derived from the content reference projection
The system SHALL derive a media item's usage only from the relational
media-reference projection that the deletion guard also checks. An entry SHALL
count as using an item when its current draft snapshot or its current published
snapshot references the item in an entry field or in a block field. Retained drafts SHALL count, including SEO and hidden block locations. For readers without
Trash access omit retained owners' details while keeping the full distinct usage count.
Writers SHALL see retained owners marked `inTrash` with draft usage. Every media
read result SHALL carry `usageCount`, the number of distinct entries using the
item. A single-item read SHALL also return up to 50 visible using entries, ordered by
entry update time descending and then entry ID descending. Each entry SHALL
report its ID, model key, draft title, draft slug when present, and derived
entry status (`draft`, `published`, or `changed`). Each entry SHALL list every
location that references the item: an entry field, or a block's field together
with the block's key and type. Each location SHALL say whether the draft, the
published snapshot, or both reference it. `usageCount` SHALL remain the full
count when the returned list is truncated. A media item SHALL be refused
deletion exactly when its `usageCount` is greater than zero.

#### Scenario: Draft and published usage are distinguished
- **WHEN** an entry's published snapshot uses an image in a hero block and its
  newer draft has replaced that image with another
- **THEN** the first image reports that entry with the block location marked
  published only, and the second image reports it marked draft only

#### Scenario: One entry with several references counts once
- **WHEN** one entry references the same image in an entry field and in two
  block fields
- **THEN** the image's `usageCount` is 1 and its usage lists that entry once
  with three locations

#### Scenario: Usage guidance agrees with the deletion guard
- **WHEN** a writer requests deletion of an item whose `usageCount` is 1
- **THEN** the request is refused as in use, and after the entry stops
  referencing the item in both its draft and published snapshots, `usageCount`
  is 0 and the deletion request is accepted

#### Scenario: A heavily used item is truncated
- **WHEN** 60 active entries use one image
- **THEN** its single-item read returns 50 entries and `usageCount` 60

#### Scenario: Purge frees only the reference
- **WHEN** the sole owner of a gallery image moves to Trash and is then purged
- **THEN** usage stays one until purge, drops to zero after purge and the image remains active

### Requirement: Media items carry optional descriptive metadata
Every media item SHALL carry three optional descriptive values in addition to
its technical metadata: `alt`, a plain-text alternative text of at most 1,000
characters; `caption`, a plain-text caption of at most 2,000 characters; and
`focalPoint`, a pair `{x, y}` of finite numbers each from 0 to 1 inclusive,
where `{0, 0}` is the top-left corner of the displayed image. A value that is
not set SHALL be absent. Lengths SHALL be counted in Unicode code points.
Uploading a new item SHALL leave all three values absent. Every media result
of the list, get, create, delete-request, retry-delete and metadata update use
cases SHALL include the values that are set. Descriptive metadata SHALL be
stored once per media item and shared by every usage of that item.

#### Scenario: A new upload has no descriptive metadata
- **WHEN** an editor uploads a valid image
- **THEN** the created media result has no `alt`, `caption` or `focalPoint`

#### Scenario: Results describe stored metadata
- **WHEN** a viewer lists or gets an item whose alt text and focal point are
  set and whose caption is not
- **THEN** the result contains the stored `alt` and `focalPoint` and no
  `caption`

### Requirement: Writers update media metadata with optimistic concurrency
The system SHALL provide a transport-neutral media metadata update use case
that requires `media:write` before any read. Its input SHALL name the media
item, the expected `updatedAt` of the version the writer edited, and any of
`alt`, `caption`, `focalPoint` and `tags`, where an omitted value stays
unchanged and `null` clears `alt`, `caption` or `focalPoint`. `tags` SHALL be
an array that replaces the item's complete tag set; an empty array removes
every tag. At least one value SHALL be supplied. Tags SHALL follow the media
tag normalization and limits.

Text values SHALL be validated as plain text. Leading and trailing whitespace
SHALL be removed and a value that is empty after trimming SHALL clear the
stored value. The alt text SHALL contain no control characters, including
line breaks. The caption SHALL normalize `CRLF` and `CR` line breaks to `LF`
and SHALL contain no other control characters. Neither value SHALL contain
unpaired surrogate code points. Markup in a value SHALL be stored verbatim as
text and never interpreted. The focal point SHALL be `null` or an object with
exactly the finite numbers `x` and `y`, each from 0 to 1 inclusive. An invalid
input SHALL be rejected with `CONTENT_INVALID_STATE` before any read.

An unknown media item SHALL produce a not-found result. Only an `active` item
SHALL be editable; an item that is `deleting` or `delete_failed` SHALL be
refused with `CONTENT_INVALID_STATE`. When the expected `updatedAt` differs
from the stored one, the update SHALL fail with `MEDIA_UPDATE_CONFLICT` and
change nothing. When the normalized values equal the stored values, the use
case SHALL write nothing and return the current item with the build outcome
`not-dispatched`. Otherwise it SHALL store the new values and set `updatedAt`
to the later of the current time and the expected `updatedAt` plus one
millisecond, so that every committed change produces a new `updatedAt`.

Tags SHALL be stored in the same atomic mutation as the other values. A change
of tags alone SHALL never change the published-content version or build work.
When `alt`, `caption` or `focalPoint` change and a current published snapshot
of any entry references the item, the same atomic mutation SHALL increment the published-content version and enqueue or
coalesce a site build with the reason `media_metadata`, the editing actor as
requester and no publication snapshot; the result SHALL report the build
outcome `queued` with the target version. When only drafts reference the item,
or nothing does, the mutation SHALL change neither the published-content
version nor build work, and the result SHALL report `not-dispatched`.
Published snapshots SHALL never be modified by a metadata update.

#### Scenario: A viewer cannot edit metadata
- **WHEN** a viewer updates the alt text of an active item
- **THEN** the update fails with `AUTHORIZATION_DENIED` and nothing is read
  or written

#### Scenario: An editor sets alt text on an unused item
- **WHEN** an editor sets the alt text `  Red bicycle  ` on an active item that
  no entry uses, with the item's current `updatedAt`
- **THEN** the item stores `Red bicycle`, its `updatedAt` advances, and the
  result reports `not-dispatched` with the published-content version unchanged

#### Scenario: Metadata of published media goes live on the next build
- **WHEN** an editor changes the caption of an item that a published entry
  uses
- **THEN** in one atomic mutation the caption is stored, the
  published-content version increments once, and one pending build with the
  reason `media_metadata` carries the new target version, and the result
  reports `queued` with that version

#### Scenario: Draft-only usage requests no build
- **WHEN** an editor changes the focal point of an item that only an
  unpublished draft uses
- **THEN** the focal point is stored and neither the published-content
  version nor build work changes

#### Scenario: A stale edit is refused
- **WHEN** two writers read the same item and both submit alt text with the
  `updatedAt` they read
- **THEN** the first update commits and the second fails with
  `MEDIA_UPDATE_CONFLICT`, leaving the first writer's values in place

#### Scenario: Clearing a value
- **WHEN** an editor submits `caption: null` and `alt: "   "` for an item that
  has both values
- **THEN** both values are absent afterwards and the focal point is unchanged

#### Scenario: Invalid values are rejected before reading
- **WHEN** an editor submits a focal point `{x: 1.2, y: 0.5}`, an alt text of
  1,001 code points, an alt text containing a line break, or a caption
  containing a tab
- **THEN** the update fails with `CONTENT_INVALID_STATE` and no media read or
  write occurs

#### Scenario: Media being deleted cannot be edited
- **WHEN** an editor updates an item whose status is `deleting` or
  `delete_failed`
- **THEN** the update fails with `CONTENT_INVALID_STATE` and nothing changes

#### Scenario: Tags change without a build
- **WHEN** an editor replaces the tags of an item that a published entry uses with `["Birch", "Ibiza "]` and the current `updatedAt`
- **THEN** the item stores the tags `birch` and `ibiza`, its `updatedAt` advances, and the result reports `not-dispatched` with the published-content version unchanged

#### Scenario: Combined update follows the descriptive rule
- **WHEN** an editor changes the caption and the tags of an item that a published entry uses in one update
- **THEN** both are stored in one mutation, and the published-content version increments once with one pending `media_metadata` build

#### Scenario: Tags are cleared
- **WHEN** an editor submits `tags: []` for an item with three tags
- **THEN** the item has no tags afterwards and its other values are unchanged

#### Scenario: An unchanged submission writes nothing
- **WHEN** an editor submits the alt text the item already stores, or a tag
  set equal to the stored set after normalization, with the current
  `updatedAt`, for an item that a published entry uses
- **THEN** nothing is written, `updatedAt` is unchanged, and the result
  reports `not-dispatched`

### Requirement: SEO images count as media usage
An entry SHALL use a media item when its current draft or current published
snapshot names the item as its SEO image. Such usage SHALL count in
`usageCount`. It SHALL appear in the bounded usage list as an SEO image
location with its draft and published states, and it SHALL make the deletion
use case refuse the item with `MEDIA_IN_USE`. A published SEO image SHALL make
the item servable by the public media read and SHALL make metadata edits of the
item advance the published version and request a build, exactly as a
published field or block reference does.

#### Scenario: Metadata edit of a published SEO image
- **WHEN** a writer edits the alt text of media used only as a published SEO
  image
- **THEN** the update advances the published version and enqueues or
  coalesces a `media_metadata` build

#### Scenario: Draft-only SEO image
- **WHEN** media is used only by a draft SEO image
- **THEN** its `usageCount` is 1, its deletion is refused, and a metadata edit
  changes neither the published version nor build work

### Requirement: Writers can detach draft-only usage before deleting media
A writer SHALL be able to detach media from up to 50 distinct using entries across bounded requests on Node and Cloudflare. Each request SHALL require both `media:write` and `content:write` before reading or writing application data. A missing or inactive item SHALL fail with `CONTENT_INVALID_STATE`.

Admission SHALL inspect current draft and published usage in one consistent read. Any retained draft usage, current published usage or a 51st distinct using entry SHALL fail with `MEDIA_IN_USE` before any draft changes. For 1–50 eligible entries admission SHALL return all distinct entry IDs with their current draft revisions and leave the item active. With zero uses it SHALL request guarded deletion directly.

Each entry step SHALL address exactly one entry at a caller-supplied revision. It SHALL enforce active status, absence of retained and published usage and the 50-entry ceiling at the mutation boundary, including for a direct call. It SHALL save a still-using draft only at the expected revision, with the requesting actor as editor and one revision increment. If an eligible active item is already absent from the named draft (including a permanently purged entry), the step SHALL report completion without a write. If an edited draft still uses the item, the step SHALL fail with `CONTENT_REVISION_CONFLICT`. Every successful step SHALL leave the media active.

Finishing SHALL perform the ordinary atomic zero-reference check, transition to `deleting` and enqueue exactly one `media.delete.requested` event. Any remaining use, including a new use outside the admitted set, SHALL yield `MEDIA_IN_USE` and preserve active status. The protocol SHALL never automatically add a newly discovered draft to a previously admitted set.

Removing the item from a draft SHALL clear a media field whose value is the
item, remove an element whose value is the item from a list of media, and
clear an SEO image that is the item. It SHALL apply at every nesting depth of
groups and lists, in entry fields and in the data of visible and hidden blocks
alike, and SHALL leave every other value, block, block envelope and the
title and slug unchanged. A draft may afterwards miss a required value or fall
below a list minimum; draft validation accepts that and publication reports
it. A published snapshot SHALL never be rewritten, so detaching requests no
build and never changes public delivery. Without the option, deletion SHALL
behave exactly as before.

Each draft save SHALL atomically update its content and derived projections. Failure SHALL preserve the original error, previously committed steps and the current values of pending drafts. A retry SHALL operate on committed state.

#### Scenario: Draft-only usage is detached and the item is queued
- **WHEN** an editor completes admission, both entry steps and finish for an image that
  two entries use only in their drafts, one in a `cover` field and one in an
  `image` block and in a gallery list
- **THEN** the `cover` field is cleared, the block's `image` value is cleared,
  the gallery element is removed, each draft's revision advances by one with
  the editor as its last editor, the image's `usageCount` is 0, and the item is
  `deleting` with one deletion event queued

#### Scenario: Published usage refuses detaching without changing drafts
- **WHEN** a writer requests deletion with the detach option of an image that a
  current published snapshot uses
- **THEN** the request fails with `MEDIA_IN_USE`, no draft revision changes,
  and the item stays `active`

#### Scenario: A published-only usage is released by publishing
- **WHEN** an entry's published snapshot uses an image in a block, the writer
  removes that block from the draft and saves it, and later publishes the
  entry
- **THEN** after the save the image reports that entry with the block location
  marked published only and deletion is refused as in use, and after the
  publication its `usageCount` is 0 and an ordinary deletion request is
  accepted

#### Scenario: Detaching requires content write permission
- **WHEN** an actor with `media:write` but without `content:write` requests
  deletion with the detach option
- **THEN** the request fails with the stable authorization error before any
  read or write

#### Scenario: Too many using entries are refused
- **WHEN** 51 entries use an image only in their drafts and a writer requests
  deletion with the detach option
- **THEN** the request fails with `MEDIA_IN_USE` and no draft changes

#### Scenario: A concurrent draft edit stops detaching
- **WHEN** a using entry's draft is saved by someone else after the detach
  request read it and before the request saves it, and the edited draft still uses the item
- **THEN** the request fails with `CONTENT_REVISION_CONFLICT`, the concurrent
  draft is kept, and the item stays `active`

#### Scenario: A new reference committed during detaching blocks deletion
- **WHEN** another draft starts using the item after detaching saved the last
  known using draft and before deletion is requested
- **THEN** the request fails with `MEDIA_IN_USE` and the item stays `active`

#### Scenario: A lost entry response can be replayed
- **WHEN** the save commits but the caller loses its response and resends that entry and revision
- **THEN** the step acknowledges the absent reference, preserves the new revision and enqueues no event

#### Scenario: A publication appears between steps
- **WHEN** another editor publishes a use after admission but before the next draft mutation
- **THEN** the next step fails with `MEDIA_IN_USE`, earlier saves survive, and neither the named draft nor the publication changes

#### Scenario: Two finish requests race
- **WHEN** two writers finish after the last draft save
- **THEN** at most one changes the media status and exactly one deletion event commits

#### Scenario: A protected owner enters Trash after admission
- **WHEN** any current using draft moves to Trash before a direct or resumed detach step
- **THEN** the step fails with `MEDIA_IN_USE`, committed earlier saves survive and no retained draft or pending draft is modified

### Requirement: Media items carry normalized organizational tags
Every media item SHALL carry a set of zero to 20 tags for admin organization.
A tag SHALL reject control characters before trimming, trim surrounding spaces,
and convert ASCII A–Z to a–z. The result SHALL match `[a-z0-9-]{1,40}`:
only lowercase Latin ASCII letters, digits and the ordinary hyphen U+002D.
Internal spaces, non-ASCII characters, emoji, commas and other punctuation SHALL
be rejected. NFKC, transliteration and space-to-hyphen replacement SHALL NOT be
applied. Tags that are
equal after normalization SHALL count once. An input whose normalized distinct
tags exceed 20, or that contains an invalid tag, SHALL be rejected with
`CONTENT_INVALID_STATE` before any read, naming the offending position.
Uploading a new item SHALL accept an optional tag list with the same rules and
SHALL store it atomically with the new metadata; an invalid list SHALL be
rejected before any object is stored. Every media result of the list, get,
create, delete-request, retry-delete and metadata update use cases SHALL
include the item's tags sorted in ascending code-point order, as an empty list
when it has none. Tags SHALL never appear in public content, the build export,
published snapshots or MCP results, and SHALL not count as media usage.
Removing a media item's metadata after object deletion SHALL remove its tags
in the same atomic step.

#### Scenario: Normalization unifies variants
- **WHEN** an editor uploads an image with the tags `Readymag`, ` readymag ` and `Black-Friday`
- **THEN** the created item carries exactly `black-friday` and `readymag`

#### Scenario: Invalid tags are refused before storage
- **WHEN** an upload or update supplies 21 distinct tags, an empty tag, a tag of 41 code points, or a tag containing a comma or a line break
- **THEN** it fails with `CONTENT_INVALID_STATE` naming the position, and no object, metadata or tag is stored or changed

#### Scenario: Tags use only the selected ASCII alphabet
- **WHEN** an editor supplies `Выставка`, `ＲＥＡＤＹＭＡＧ`, `project summer`, an emoji, or a tag with a control character even at its edge
- **THEN** the request fails before any read or storage with the offending tag position

#### Scenario: ASCII normalization preserves hyphens and digits
- **WHEN** an editor supplies ` Project-2026 `
- **THEN** the normalized tag is `project-2026`

#### Scenario: Deleted media leave no tags
- **WHEN** deletion dispatch removes the metadata of a tagged item
- **THEN** none of its tags remain and catalog counts no longer include it

### Requirement: Media lists filter by tags and expose a tag catalog
The media list use case SHALL accept up to five tags, normalized like stored
tags; an item SHALL match only when it carries every requested tag, combined
with the existing search, type and sort. An unknown tag SHALL produce an empty
page, not an error. More than five tags or an invalid tag SHALL be rejected
before any read. A continuation SHALL be valid only with the same normalized
tag set, search, type and sort.

The system SHALL provide a tag catalog use case requiring `content:read` that
returns tags in ascending code-point order with the number of media items
carrying each, counting items in every lifecycle status until their metadata is
removed. It SHALL accept an optional prefix normalized like a tag and matched as
a literal prefix, a limit from 1 to 100 defaulting to 50, and a cursor valid only
with the same prefix. Tags without items SHALL not be listed. Viewers SHALL be
able to list, filter and read tags; only `media:write` SHALL change them.

#### Scenario: Filter by two tags
- **WHEN** a viewer lists media with the tags `birch` and `ibiza`, where three items carry both and two carry only `birch`
- **THEN** the page contains exactly the three items, in the requested sort order

#### Scenario: Catalog for autocomplete
- **WHEN** an editor reads the catalog with the prefix `Re`
- **THEN** it returns tags starting with `re` such as `readymag` with their counts, in ascending order, and no tag that only contains `re` elsewhere

#### Scenario: Too many filter tags
- **WHEN** a client lists media with six tags
- **THEN** the request is rejected before any media read

### Requirement: Every upload records a content hash for deduplication
Every successful upload SHALL record the SHA-256 digest of the exact stored
bytes as 64 lowercase hexadecimal characters, computed after format
verification and before metadata is committed, identically on Node and
Cloudflare. An upload rejected before metadata creation or whose metadata write
rolls back SHALL record no hash. A failure to return the result after commit
SHALL preserve the stored hash. The hash SHALL never change after creation;
metadata and tag updates SHALL keep it. Identical
bytes uploaded twice SHALL create two items with the same hash; the hash SHALL
NOT be unique and SHALL NOT refuse an upload. A media list SHALL be able to
restrict results to `active` items with a given hash, requiring `content:read`
like every media list. Hashes SHALL NOT be counted as usage and SHALL NOT
change the published-content version or build work.

#### Scenario: Upload records the hash
- **WHEN** an editor uploads a PNG whose bytes have SHA-256 `h`
- **THEN** the created item carries `h`, and a list filtered by `h` returns it

#### Scenario: Deleting item is not a match
- **WHEN** an item with hash `h` is marked `deleting` and a client lists by `h`
- **THEN** the item is not returned

#### Scenario: Hash remains discoverable after a failed response
- **WHEN** an upload commits with hash `h`, the response read fails, and an
  authorized reader later lists active items by `h`
- **THEN** the committed item is returned and its stored bytes have digest `h`
