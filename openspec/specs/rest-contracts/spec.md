# rest-contracts Specification

## Purpose

Defines the versioned, runtime-validated REST data contracts and transport
conventions shared by Lace API implementations, clients, and documentation.

## Requirements

### Requirement: Shared versioned content DTOs
The system SHALL provide one shared runtime contract for the `/api/v1` content
surface. It SHALL validate request and response representations for content
models, including each model's serializable discriminated field-descriptor map
and allowed registered block-definition metadata; admin entry lists, entry
details, complete-draft saves, publications, and deletions; public page,
collection, path, media, and build-export reads; media metadata; site-build
state; cursor pagination; and the error envelope. Field and block metadata
SHALL represent only the supported portable field types and their portable
options, including defaults and constraints where present, and SHALL reject
unknown descriptor keys, executable values, or non-JSON values. Each model's
block-definition metadata SHALL correspond only to its declared allowed block
types and include the stable type, schema version, display metadata, field map,
and optional default data. When present, it SHALL contain exactly one
definition for each allowed block type and no other definition, matched by the
definition's stable type and independent of the order of either list; a model
that lists an allowed block type more than once SHALL NOT carry
block-definition metadata. The representations SHALL use JSON primitives and
objects only, SHALL expose content values through explicit DTOs rather than
persistence rows, and SHALL remain usable by both Node and Cloudflare API
implementations.

#### Scenario: A content response crosses a runtime boundary
- **WHEN** an API implementation returns an entry, public content, media
  metadata, build export, or site-build DTO that satisfies the shared contract
- **THEN** a client can validate the JSON payload without importing a database
  schema or a runtime-specific API package

#### Scenario: Model field metadata crosses a runtime boundary
- **WHEN** an API implementation returns a configured content model with text,
  textarea, rich-text, number, boolean, date, datetime, select, URL, or media
  field metadata
- **THEN** a browser client can validate the descriptor type and its portable
  options without importing server configuration code or executable validators

#### Scenario: Allowed block metadata crosses a runtime boundary
- **WHEN** an API implementation returns a configured content model that allows
  one or more registered blocks
- **THEN** a browser client can validate metadata for exactly those block types
  and render their portable fields without importing a server-side registry

#### Scenario: Block definitions in a different order are accepted
- **WHEN** a content model allows `hero` and `quote` blocks and its
  block-definition metadata lists the `quote` definition before the `hero`
  definition
- **THEN** contract validation accepts the model and keeps both definitions in
  the order received

#### Scenario: Block definitions that do not cover the allowed types are rejected
- **WHEN** a content model's block-definition metadata omits an allowed block
  type, adds a type the model does not allow, or describes one type twice
- **THEN** contract validation rejects the model with the block-definition
  mismatch issue

#### Scenario: Duplicate allowed block types cannot carry definitions
- **WHEN** a content model lists the same allowed block type twice and carries
  block-definition metadata
- **THEN** contract validation rejects the model with the block-definition
  mismatch issue

#### Scenario: A malformed mutation is rejected before dispatch
- **WHEN** a client submits a create, draft-save, publish, or delete payload
  that is missing a required value, contains an unknown key, or supplies a
  value with the wrong JSON type
- **THEN** contract validation rejects it before an application mutation runs

### Requirement: JSON transport values retain stable representations
The system SHALL encode timestamps as ISO-8601 UTC strings, validate and
serialize them through shared transforms, and reject non-UTC or invalid date
strings. Cursors SHALL remain opaque non-empty transport strings; clients SHALL
not need to decode them. Shared contracts SHALL validate ETag and
idempotency-key header values used by their associated content operations. The
public build-export response SHALL use an ETag derived from the published-state
version; when a request supplies that current valid entity tag in
`If-None-Match`, it SHALL return `304 Not Modified` with the matching ETag and
no response body. A changed or absent valid entity tag SHALL produce the
validated build-export representation with its current ETag.

Build-export validators SHALL accept exactly one strong `"N"` or weak `W/"N"` tag whose decimal version is a non-negative safe integer, preserving the received spelling. Weak comparison SHALL compare the encoded version. Arbitrary opaque tags, lists, wildcards, signs, fractions, lowercase weak prefixes, whitespace inside the tag, and unsafe integers SHALL be rejected. The origin SHALL emit the strong form.

#### Scenario: A timestamp is serialized for JSON
- **WHEN** a portable content value contains a valid UTC timestamp
- **THEN** its response DTO exposes a canonical ISO-8601 UTC string and the
  corresponding request or response schema accepts that string

#### Scenario: An invalid transport primitive is supplied
- **WHEN** a request contains an invalid timestamp, empty cursor, malformed
  ETag, or empty or overlong idempotency key
- **THEN** shared contract validation reports a validation error without
  interpreting the value as an application command

#### Scenario: A conditional build export is current
- **WHEN** a client supplies the ETag for the current published-state version
  in `If-None-Match`
- **THEN** the API returns `304 Not Modified` with that ETag and an empty body

#### Scenario: A conditional build export is stale
- **WHEN** a client omits `If-None-Match` or supplies a valid ETag for an older
  published-state version
- **THEN** the API returns the validated build-export DTO and the current ETag

#### Scenario: Weak and strong versions agree
- **WHEN** a consumer supplies `W/"7"` for published-state version 7
- **THEN** validation succeeds and the API returns an empty `304` with origin ETag `"7"`

#### Scenario: Unsupported validators are rejected
- **WHEN** a consumer supplies `*`, `"hash"`, `"1", "2"`, or an unsafe numeric version
- **THEN** shared validation rejects the value

### Requirement: Mutable request preconditions are unambiguous
The complete-draft-save, publish, revert, and delete contracts SHALL use a
non-negative integer `expectedRevision` in the JSON body as the canonical
generated-client precondition. They SHALL also accept an equivalent `If-Match`
revision header for HTTP clients. If both are supplied, their revisions SHALL
match; a missing body value may be supplied by `If-Match`, and a disagreement
SHALL be rejected as a validation failure before the operation reaches
application code. The duplicate contract SHALL accept the same optional body
value and header with the same agreement rule, and SHALL allow both to be
absent. The unpublish contract SHALL require a non-empty
`expectedPublishedSnapshotId` in the JSON body and SHALL not interpret
`If-Match`, because entry tags identify draft revisions.

Mutation `If-Match` SHALL accept only strong revision tags; a weak tag SHALL fail validation even when its numeric revision agrees with the body.

#### Scenario: Header and body revisions agree
- **WHEN** a client sends the same expected revision in the request body and
  `If-Match` header
- **THEN** the shared precondition parser produces that revision for the
  mutation command

#### Scenario: Header and body revisions disagree
- **WHEN** a client sends different revisions in the body and `If-Match`
- **THEN** the request is rejected with a stable validation issue and no
  mutation is attempted

#### Scenario: A stale deletion is rejected atomically
- **WHEN** a client requests deletion with an expected revision that no longer
  identifies the current draft, or when the entry's publication state changes
  after that revision was read
- **THEN** deletion fails with `CONTENT_REVISION_CONFLICT` and leaves the entry,
  public route, published state, and build work unchanged

#### Scenario: A weak mutation precondition is rejected
- **WHEN** a writer supplies `W/"4"` in `If-Match` with expected revision 4
- **THEN** validation rejects the request before any mutation

#### Scenario: Unpublish requires the expected publication
- **WHEN** an administrator sends an unpublish request without
  `expectedPublishedSnapshotId`
- **THEN** the request fails with `VALIDATION_FAILED` at
  `/expectedPublishedSnapshotId` and nothing is unpublished

#### Scenario: Duplicate without a precondition
- **WHEN** a writer duplicates a collection entry without `expectedRevision` or
  `If-Match`
- **THEN** the copy is created from the source draft revision that the server
  read

### Requirement: Admin entry reads supply the draft precondition
An authorized successful `GET /api/v1/admin/entries/{entryId}` SHALL return
`ETag` as the draft revision in quoted decimal form, for example `"7"` for
revision 7. The header and the DTO's `draft.revision` SHALL come from the
same read. This response SHALL use `Cache-Control: no-store`; entry detail
requests with `If-None-Match` SHALL still return the current authorized
entry as `200`. The entry tag SHALL be accepted verbatim by every operation
that accepts a draft revision through `If-Match`. The JSON preconditions,
media metadata tags, publication snapshot guard for unpublish and public
conditional-read contracts SHALL keep their existing meanings.

#### Scenario: Read and save with the returned tag
- **WHEN** an authorized writer loads an entry at revision 7, then sends a
  valid complete-draft save with the returned `ETag` as its only revision
  precondition
- **THEN** the read carries `ETag: "7"`, the save advances the draft to
  revision 8, and the next detail read returns `ETag: "8"` and revision 8

#### Scenario: Another writer has saved
- **WHEN** a permitted mutation attempts to update the entry with a tag
  obtained before another writer advanced its draft revision
- **THEN** it receives `409 CONTENT_REVISION_CONFLICT` and the competing
  mutation changes no draft, publication or build state

#### Scenario: The publication changes without a draft edit
- **WHEN** an authorized caller rereads an entry with `If-None-Match`
  after it is published at the same draft revision
- **THEN** the response is `200` with the current publication in the DTO,
  the same draft tag, and `Cache-Control: no-store`

### Requirement: Errors use stable sanitized envelopes
The system SHALL represent every transport failure as `{ error: { code,
message, details? } }`. Validation failures SHALL use `VALIDATION_FAILED` with
field issues whose paths use JSON Pointer notation; the envelope SHALL not
expose stack traces, SQL text, or validator-internal objects. Content
validation failures raised while creating, saving, or publishing an entry
(model fields, system fields, and block keys, types, versions, and data) SHALL
use the same `422` `VALIDATION_FAILED` envelope, with one issue per failure
carrying its stable issue code, a sanitized message that does not repeat the
submitted value, and the JSON Pointer of the failing location. Each existing
domain/application error SHALL map to exactly one stable status and code pair:
`AUTHORIZATION_DENIED` to `403`, `CONTENT_INVALID_STATE` to `422`, and each of
`CONTENT_MODEL_CARDINALITY_CONFLICT`, `CONTENT_NOT_PUBLISHED`,
`CONTENT_PAGE_SINGLETON`, `CONTENT_PUBLISHED_IMMUTABLE`,
`CONTENT_REVISION_CONFLICT`, `CONTENT_ROUTE_CONFLICT`, `MEDIA_IN_USE`, and
`MEDIA_UPDATE_CONFLICT` to `409`, preserving the same code as its machine-readable error code. The
transport contract SHALL also represent a missing API resource as `NOT_FOUND`
with `404`, an exhausted request limit as `RATE_LIMITED` with `429`, and an
oversized request body as `PAYLOAD_TOO_LARGE` with `413`.

#### Scenario: A revision conflict is reported safely
- **WHEN** an optimistic content mutation reaches an existing revision conflict
- **THEN** the API can return status `409` with code
  `CONTENT_REVISION_CONFLICT` and only documented conflict details

#### Scenario: Deleting referenced media is reported as in use
- **WHEN** a writer requests deletion or retries deletion of media that content
  still references
- **THEN** the API returns status `409` with code `MEDIA_IN_USE` and a
  sanitized message that names no entry or storage detail

#### Scenario: Request validation fails safely
- **WHEN** validation rejects a submitted field or header
- **THEN** the API can return status `422` with code `VALIDATION_FAILED` and
  stable JSON Pointer issue paths without a stack trace, SQL text, or
  implementation-specific validator output

#### Scenario: Invalid block data is rejected with its pointer
- **WHEN** a writer saves a complete draft whose first block's rich-text field
  contains a node outside the shared allowlist
- **THEN** the API returns status `422` with code `VALIDATION_FAILED` and an
  issue whose path is `/blocks/0/data/body`, and the draft revision is
  unchanged

#### Scenario: Publication validation is rejected with its pointer
- **WHEN** an admin publishes a draft that lacks a model field required for
  publication
- **THEN** the API returns status `422` with code `VALIDATION_FAILED` and an
  issue whose path is `/fields/<key>` with code `missing_required_field`, and
  nothing is published

#### Scenario: A resource does not exist
- **WHEN** a caller requests an unknown API route or content resource
- **THEN** the API returns status `404` with code `NOT_FOUND` and a sanitized
  error envelope

#### Scenario: A request crosses an operational limit
- **WHEN** a caller exceeds a configured request-rate or body-size limit
- **THEN** the API returns the corresponding stable `RATE_LIMITED` or
  `PAYLOAD_TOO_LARGE` error envelope without disclosing limiter internals

#### Scenario: Page lifecycle refusals are conflicts
- **WHEN** an administrator deletes or duplicates a page entry
- **THEN** the API returns status `409` with code `CONTENT_PAGE_SINGLETON` and
  the entry is unchanged

#### Scenario: Unpublishing an unpublished entry is a conflict
- **WHEN** an administrator unpublishes an entry without a current publication
- **THEN** the API returns status `409` with code `CONTENT_NOT_PUBLISHED`

#### Scenario: A stale media metadata edit is a conflict
- **WHEN** a writer updates media metadata with an `If-Match` tag that no
  longer identifies the stored version
- **THEN** the API returns status `409` with code `MEDIA_UPDATE_CONFLICT` and a
  sanitized message, and the item is unchanged

### Requirement: Security administration contracts reveal secrets only once
The shared REST contracts SHALL validate setup-admin, user list/update,
invitation, password-reset and build-token lifecycle requests and responses.
They SHALL NOT define a request that creates a user with an administrator-chosen
password. A token-creation response SHALL contain the plaintext credential
exactly once; all later representations SHALL exclude it and contain only safe
token metadata. An invitation or administrator password-reset response SHALL
contain its link only when the delivery outcome is not `sent`, and invitation
listings SHALL never contain tokens or links. Rate-limit responses SHALL use the
shared error envelope with code `RATE_LIMITED` and a positive integer
`Retry-After` header.

#### Scenario: Token metadata is listed
- **WHEN** a client validates a build-token list or revocation response
- **THEN** the representation contains its identifier, name, prefix,
capabilities, lifecycle timestamps, and never the plaintext credential or its
stored verifier

#### Scenario: Sent invitation carries no link
- **WHEN** an invitation response reports delivery `sent` and includes a link
- **THEN** contract validation rejects the payload

### Requirement: Direct account creation has a closed credential-safe contract
The shared REST contracts SHALL define a strict creation request containing
only `email` and `role`. The address SHALL satisfy the existing account email
validation after trimming, and the role SHALL be one of `admin`, `editor` or
`viewer`. The strict success response SHALL contain `user` in the managed user
shape with `disabled: false`, the closed `delivery` outcome and `link` exactly
when `delivery.status` is `failed`. The link SHALL be a token-bearing reset
URL with the token in its fragment. Neither payload SHALL contain a password,
provider credential state or a separate token field. The API specification
SHALL describe the session-only route, request, response and error outcomes.

#### Scenario: Legacy password-bearing input
- **WHEN** a create request includes the old `password` field or any unexpected field
- **THEN** shared validation rejects it and no account is created

#### Scenario: Delivery and link disagree
- **WHEN** a creation response includes a link with a `sent` outcome, or omits the link with a `failed` outcome
- **THEN** shared validation rejects the response

### Requirement: Model discovery transports optional sidebar icons
The shared model discovery contract used by authorized REST and MCP reads
SHALL carry an optional `icon` string on each model. The model response
schema SHALL document the option in OpenAPI and accept one recognized emoji
sequence or a lowercase kebab-case icon identifier beginning with an ASCII
letter. The string SHALL fit within 64 UTF-16 code units. A syntactically
valid identifier outside the local catalog SHALL pass transport validation
so that an admin version with a smaller catalog can use its kind fallback.
Public entry payloads and build exports SHALL keep their existing shape.

#### Scenario: Model discovery preserves icon metadata
- **WHEN** an authorized client discovers models on Node or Cloudflare with
  one configured Lucide name, one emoji, and one omitted icon
- **THEN** both shared transport representations contain exact strings for
  the first two models and omit the property on the third

#### Scenario: A newer icon name reaches the admin fallback
- **WHEN** a metadata response carries a well-formed icon name unknown to
  the installed admin
- **THEN** the shared response schema accepts that name and delivers the
  rest of the model list

#### Scenario: Malformed icon metadata fails response validation
- **WHEN** discovery metadata contains a non-string, an empty or overlong
  string, whitespace around its value, or multiple emoji
- **THEN** shared response validation rejects it

### Requirement: Media transport preserves verified metadata and safe binary headers
The shared REST contract SHALL expose bounded media list and metadata responses
without storage keys, and define a multipart upload field named `file` with a
non-empty filename. Every media DTO SHALL name its uploader as `createdBy` with
an `id` and a non-empty `displayName`, and SHALL carry `usageCount`, a
non-negative integer counting the distinct entries that use the item. Media
created by upload SHALL carry positive integer `width` and `height` display
dimensions. The transport SHALL treat the verified binary format, not a
caller-supplied `Content-Type` or filename, as authoritative. Binary responses
SHALL use the verified MIME type and a safely encoded display filename; no
filename-derived value may create, split, or override an HTTP response header.

#### Scenario: A claimed MIME type disagrees with bytes
- **WHEN** a multipart upload declares an allowed MIME type but its `file`
  bytes are another, unsafe, or malformed format
- **THEN** the API returns the stable validation envelope and creates neither
  an object nor a metadata record

#### Scenario: A hostile display filename is delivered
- **WHEN** valid media has a filename containing controls or header-like text
- **THEN** its binary response contains only safe media headers and no injected
  response header or unvalidated content type

#### Scenario: An uploaded item is described without raw user IDs alone
- **WHEN** an editor uploads a valid image
- **THEN** the created media DTO contains `createdBy` with the editor's ID and
  display name, `usageCount` 0, and the image's display width and height

### Requirement: Publication responses expose independent dispatch outcomes
The shared publish response contract SHALL validate and expose the resulting
content entry, whether the request published or replayed an idempotent prior
publication, and a portable build-dispatch outcome. The outcome SHALL
distinguish accepted (optionally with a build identity), rejected, unavailable,
and not-dispatched dispatches without reporting build completion. A validated
client SHALL be able to present publication success independently from build
dispatch state without importing application or persistence types.

#### Scenario: Publication is accepted while dispatch is unavailable
- **WHEN** publication commits successfully and its build trigger is unavailable
- **THEN** the publish response validates the published entry and an
  `unavailable` dispatch outcome, without representing publication as failed

#### Scenario: An idempotent replay is returned
- **WHEN** a publish request repeats a prior successful idempotent publication
- **THEN** the publish response validates the original entry with `replayed`
  publication state and a `not-dispatched` outcome

### Requirement: Admin entry summaries expose derived state and editor names
The admin entry-list response for `GET /api/v1/admin/models/:modelKey/entries`
SHALL contain `items`, an optional opaque `nextCursor`, and `totals`. Each item
SHALL contain the entry `id`, `modelKey`, draft `title`, `draftRevision`, entry
`updatedAt`, the draft `slug` when present, a derived `status`, `updatedBy`
with the draft's last editor `id` and non-empty `displayName`, and
`listValues`. `status` SHALL be `draft` when the entry has no published
snapshot, `published` when the published snapshot's revision equals the draft
revision, and `changed` when a published snapshot exists and the draft revision
differs. Items with `published` or `changed` status SHALL include
`publishedSnapshotId` and `publishedAt`, the ISO-8601 UTC time of the current
publication; `draft` items SHALL include neither. `listValues` SHALL be a JSON
object that holds only the model's configured `listFields` keys present in the
draft, each with a string, number, or boolean value. `totals` SHALL contain
non-negative integer `all`, `draft`, `published`, and `changed` counts for the
model under the request's search term, independent of its status filter and
cursor. The shared contract SHALL reject an item whose status disagrees with
its publication fields or whose list value is not a JSON scalar.

#### Scenario: A list shows state without a second request
- **WHEN** a model has an unpublished entry, a published unchanged entry, and a
  published entry whose draft was saved again
- **THEN** their summaries report `draft`, `published`, and `changed`, only the
  latter two include `publishedAt`, and `totals` counts one of each with `all`
  equal to three

#### Scenario: A list shows configured field values
- **WHEN** a collection declares `listFields` `["category", "author"]` and a
  draft sets only `category`
- **THEN** that entry's `listValues` contains `category` with its draft value
  and no `author` key or other field

#### Scenario: An inconsistent summary is rejected
- **WHEN** a summary reports `draft` together with `publishedAt`, or `changed`
  without `publishedSnapshotId`
- **THEN** shared contract validation rejects the payload

### Requirement: Admin entry-list queries are validated and query-bound
The admin entry-list route SHALL accept optional `q`, `status`, `sort`,
`limit`, `after`, and `filters` query parameters. `q` SHALL be trimmed; an empty result
SHALL mean no search. Shared wire validation SHALL cap terms at 200 UTF-16 code units; trusted runtime policy SHALL enforce Node 200/null versus Cloudflare 48 code units/50 final-pattern UTF-8 bytes before list reads.
A search SHALL match entries whose draft title or draft slug contains the term,
using ordinary literal LIKE with ASCII-insensitive and non-ASCII-sensitive matching, also including configured searchable draft fields. `status` SHALL be one of `draft`,
`published`, or `changed` and SHALL restrict items to that status. `sort` SHALL
be one of `updatedAt`, `-updatedAt`, `title`, `-title`, `publishedAt`, or
`-publishedAt`, or configured `field:<key>` / `-field:<key>`. A leading `-` means descending. A request without `sort` SHALL use the
collection's configured `defaultSort` from collection-query-options; for a collection without
one, and for pages and globals, the default SHALL be `-updatedAt`. Title ordering SHALL be case-insensitive for ASCII letters.
Publication-time ordering SHALL treat never-published entries as earliest.
Every order SHALL break ties by entry ID in the same direction. An unsupported
status or sort, an over-long term, or an invalid limit SHALL return the stable
`VALIDATION_FAILED` envelope with a JSON Pointer naming the parameter. A
continuation cursor SHALL be accepted only with the same model, search term,
status, effective sort (the requested sort, otherwise the default applied to the request), canonical filters and effective list-query configuration that produced it; otherwise the request SHALL fail validation
without returning a page. The generated OpenAPI document SHALL describe these
parameters and the list response schema.

`filters` SHALL be a JSON-encoded array of strict typed filter objects as defined by collection-query-options; omission or [] means no field filters. Each object SHALL carry `field` and `op`, plus only the operator's operands: `value`, `values`, `min`/`max`, or `from`/`to`. Raw filters SHALL be bounded to 8192 UTF-8 bytes before parsing. Duplicate query parameters SHALL fail validation. The API SHALL return 422 VALIDATION_FAILED for malformed or disallowed queries with value-free issues at /filters, /filters/<index>/<member>, or /sort as appropriate. It SHALL not accept client-supplied search target lists. Per-status totals SHALL apply q and all field filters but not the selected status, cursor or page limit. Shared metadata schemas SHALL expose listOptions, including defaultSort; generated OpenAPI SHALL document the complete grammar and bounds. Cursor fingerprints SHALL treat reordered filters and select-value lists as equivalent and reject configuration changes that alter effective query semantics, matching-version changes and runtime-policy changes.

Custom field cursors SHALL remain within the existing 4096-character transport
bound. Custom string sorts SHALL use the indexed entry/draft/revision anchor
protocol from collection-query-options; embedded scalar and existing
system/public boundaries SHALL retain their defined behavior. A malformed,
foreign, missing, draft-replaced, revision-changed or rank-mismatched anchor
SHALL return 422 VALIDATION_FAILED with a value-free issue at /after and no page.
The generated OpenAPI description SHALL document bounded opaque continuations,
anchor expiry and restarting from the first page with the same query. No raw
sort string or anchor contents SHALL be echoed in validation messages or logs.

GET /api/v1/admin/content-models SHALL emit listQueryLimits alongside items,
with maxSearchLength 200 and maxLikePatternBytes null on Node/VPS and 48/50 on
Cloudflare. Shared response schemas SHALL accept omitted limits with a 200/null
legacy default. Limits SHALL NOT be embedded in model definitions or their
hashes. New servers SHALL advertise their actual enforced policy. OpenAPI SHALL
document both budgets, UTF-8 accounting after literal escaping and wrappers,
ASCII-only case insensitivity and per-parameter validation pointers. contains
uses the same runtime budget as q; textual eq uses = COLLATE NOCASE and retains
200 code units. Over-budget contains SHALL fail at /filters/<index>/value. The
API SHALL NOT truncate or let D1 discover an oversized LIKE pattern.

#### Scenario: Search, filter, and sort a collection list
- **WHEN** an editor requests `q=Launch&status=changed&sort=title`
- **THEN** the response contains only changed entries whose draft title or slug
  contains `launch` in any ASCII case, ordered by title ascending, and `totals`
  counts every status among entries that match `launch`

#### Scenario: Reject an unsupported list query
- **WHEN** a client requests `status=archived`, `sort=author`, or a 201-character
  `q`
- **THEN** the API returns `422` `VALIDATION_FAILED` with the pointer `/status`,
  `/sort`, or `/q` and no list content

#### Scenario: Reject a cursor from a different query
- **WHEN** a client reuses a cursor from a `sort=title` page with
  `sort=-updatedAt` or with a different `q`
- **THEN** the API rejects the request with a validation failure instead of
  returning an inconsistent page

#### Scenario: Field sort and typed filters
- **WHEN** a configured collection receives sort=-field:year and filters=[{"field":"category","op":"in","values":["news"]},{"field":"year","op":"range","min":2020}]
- **THEN** it returns all matching entries in descending numeric year order, subject to the requested page size, with totals across statuses for those same conditions

#### Scenario: Reordered equivalent conditions retain the cursor
- **WHEN** filter objects or select operands are reordered without changing their meanings
- **THEN** the continuation cursor remains valid, while a changed operand or removed query permission invalidates it

#### Scenario: Malformed filters fail safely
- **WHEN** filters is malformed JSON, over 8192 bytes, names a disabled field or has a wrong operand type
- **THEN** the server returns 422 with a precise parameter pointer without echoing supplied values or running the list read

#### Scenario: A string anchor expires after a successful draft edit
- **WHEN** a caller continues a configured string sort after its boundary draft revision changed
- **THEN** the API returns 422 VALIDATION_FAILED at /after, and the same query without after can load a fresh first page

#### Scenario: Long field values fit bounded opaque continuations
- **WHEN** a configured text/textarea value longer than 4096 characters ends a page
- **THEN** the API emits a cursor no longer than 4096 characters and accepts it for the unchanged boundary without embedding or truncating that field value

#### Scenario: Runtime metadata advertises search capabilities
- **WHEN** the admin requests content-model metadata from Node and Cloudflare
- **THEN** responses advertise respectively 200/null and 48/50, while legacy responses without listQueryLimits validate as 200/null and model hashes remain equal

#### Scenario: Over-budget Cloudflare search fails safely
- **WHEN** q or contains exceeds either Cloudflare's character ceiling or final escaped 50-byte pattern budget
- **THEN** the API returns value-free 422 validation at /q or /filters/<index>/value before list SQL, while Node accepts the same operand when within its 200-code-unit bound

#### Scenario: A request without sort uses the collection default
- **WHEN** a collection declares `defaultSort` `field:order` and a client lists its entries without `sort`
- **THEN** the entries are ordered by draft `order` ascending with missing values last and ID ties, exactly as for `sort=field:order`, on Node and Cloudflare

#### Scenario: An explicit sort overrides the collection default
- **WHEN** the same client requests `sort=-updatedAt`
- **THEN** the entries are ordered by last edit descending, and a cursor from that page is rejected when reused without `sort`

#### Scenario: A changed default invalidates an omitted-sort cursor
- **WHEN** a client continues a page requested without `sort` after synchronization changed the collection's `defaultSort`
- **THEN** the API returns 422 VALIDATION_FAILED at /after, and the same request without after returns a first page in the new default order

### Requirement: Admin entry details name the last editor
Admin entry responses from load, create, complete-draft save, and publication
SHALL include a top-level `updatedBy` containing the draft's last editor `id`
and non-empty `displayName`, so an admin client never needs the users API to
render the editor. `displayName` SHALL be the editor's stored user name. For a
`system:` audit actor, it SHALL be `System`. For an actor without a user record,
it SHALL be `Unknown user`. Public page, collection, path, and build-export
entry DTOs SHALL keep their existing shape and SHALL NOT contain a display name
or the top-level `updatedBy`.

#### Scenario: A viewer loads an entry edited by another user
- **WHEN** a viewer loads an entry whose draft was last saved by an editor
  whose stored user name is `editor@example.test`
- **THEN** the entry response includes `updatedBy` with that editor's ID and
  `displayName` `editor@example.test`

#### Scenario: A synchronized page names the system actor
- **WHEN** an administrator loads a page singleton created by configuration
  synchronization and never saved by a user
- **THEN** its `updatedBy.displayName` is `System`

#### Scenario: Public content keeps personal names out
- **WHEN** a build or public client reads published entries
- **THEN** the payload satisfies the unchanged public entry contract and
  contains no editor display name

### Requirement: Content-model DTOs carry list fields
The admin content-model DTO SHALL include a collection's `listFields` in
declared order when the configuration declares them and SHALL omit the property
otherwise. Shared contract validation SHALL reject `listFields` on a page or
global model and a `listFields` array that is empty, repeats a name, or names a
field absent from the model's field map.

#### Scenario: The admin reads list columns from configuration
- **WHEN** an authenticated client lists content models for a configuration
  whose `posts` collection declares `listFields` `["category", "author"]`
- **THEN** the `posts` DTO contains that array and a model without list fields
  has no `listFields` property

#### Scenario: A malformed model DTO is rejected
- **WHEN** a model DTO declares `listFields` on a page or a global, or names an
  undeclared field
- **THEN** shared contract validation rejects the payload

### Requirement: Admin media-list queries are validated and query-bound
The admin media-list route SHALL accept optional `q`, `type`, `sort`, `limit`,
`after` and repeated `tag` query parameters. Up to five `tag` values SHALL be
accepted; each SHALL be normalized like a media tag, and an item SHALL match
only when it carries every requested tag. `q` SHALL be trimmed; an empty result SHALL mean
no search, and a term longer than 200 characters SHALL be rejected. A search
SHALL match media whose display filename contains the term, case-insensitively
for ASCII letters, as a literal substring. `type` SHALL be one of `image/avif`,
`image/gif`, `image/jpeg`, `image/png`, or `image/webp` and SHALL restrict items to that
MIME type. `sort` SHALL be one of `createdAt`, `-createdAt`, `filename`,
`-filename`, `size`, or `-size`. A leading `-` means descending, and the
default SHALL be `-createdAt`. Filename ordering SHALL be case-insensitive for
ASCII letters. Every order SHALL break ties by media ID in the same direction.
An unsupported type or sort, an over-long term, or an invalid limit SHALL return
the stable `VALIDATION_FAILED` envelope with a JSON Pointer naming the
parameter. A more-than-five tag list or an invalid tag SHALL fail with the
pointer `/tag` or `/tag/<index>`. A continuation cursor SHALL be accepted only
with the same search term, type, sort and normalized tag set that produced it; otherwise the request SHALL fail
validation without returning a page. The generated OpenAPI document SHALL
describe these parameters.

#### Scenario: Search, filter, and sort the library
- **WHEN** an editor requests `q=Cover&type=image/png&sort=-size`
- **THEN** the response contains only PNG items whose filename contains
  `cover` in any ASCII case, ordered from largest to smallest

#### Scenario: The default order is newest first
- **WHEN** a client lists media without `sort`
- **THEN** items are ordered by creation time descending and then media ID
  descending

#### Scenario: Reject an unsupported media-list query
- **WHEN** a client requests `type=image/svg+xml`, `sort=width`, or a
  201-character `q`
- **THEN** the API returns `422` `VALIDATION_FAILED` with the pointer `/type`,
  `/sort`, or `/q` and no list content

#### Scenario: Reject a media cursor from a different query
- **WHEN** a client reuses a cursor from a `sort=filename` page with
  `sort=-createdAt`, a different `type`, or a different `q`
- **THEN** the API rejects the request with a validation failure instead of
  returning an inconsistent page

#### Scenario: Filter the library by tags
- **WHEN** an editor requests `tag=Birch&tag=ibiza&sort=filename`
- **THEN** the response contains only items tagged both `birch` and `ibiza`, ordered by filename, and a cursor from it is refused with `tag=birch` alone

#### Scenario: Filter the library to GIF
- **WHEN** an editor requests `type=image/gif`
- **THEN** the response contains only GIF items

### Requirement: Admin media details expose usage
The admin API SHALL provide `GET /api/v1/admin/media/:mediaId` for callers with
`content:read`. It SHALL return the media DTO plus `usage`, an array of at most
50 entries. Each usage entry SHALL contain `entryId`, `modelKey`, `title`,
optional `slug`, `status` (`draft`, `published`, or `changed`), an optional `inTrash: true` marker for retained drafts visible to writers, and a non-empty
`locations` array. Each location SHALL be either `{ source: "field", field,
states }` or `{ source: "block", blockKey, blockType, field, states }`, where
`states` is a non-empty, duplicate-free subset of `draft` and `published`. An
unknown media ID SHALL return `404` `NOT_FOUND`. The response SHALL contain no
storage key, bucket name, object URL, or credential. For callers without Trash access, usage SHALL omit retained rows while preserving the full usageCount. Items in `deleting` and
`delete_failed` status SHALL also be readable.

#### Scenario: A used image lists its entries
- **WHEN** a viewer reads an image that a published post uses in its `cover`
  field
- **THEN** the response contains the image metadata, `usageCount` 1, and one
  usage entry with the post's ID, model key, title, slug, status, and a field
  location `cover` in `draft` and `published`

#### Scenario: An unknown media item is not found
- **WHEN** a client reads a media ID that does not exist
- **THEN** the API returns `404` with code `NOT_FOUND`

### Requirement: Publication response reports durable queueing
The shared publication response contract SHALL distinguish a newly queued build
request from an idempotent replay, and SHALL report the queued published-state
target version. It SHALL not report provider acceptance before the dispatcher
invokes the trigger.

#### Scenario: Publication commits before dispatch
- **WHEN** publication commits while the trigger is offline
- **THEN** the response reports publication success and a queued build target
  instead of claiming provider acceptance

### Requirement: Build request and retry HTTP contracts are explicit
The shared REST contracts SHALL define strict, versioned administrator build request and failed-build retry inputs and durable queue receipt outputs. Responses SHALL expose the queued target version and coalescing status, and errors SHALL use the shared envelope. Inputs SHALL reject command, path, environment, and arbitrary argument fields.

#### Scenario: Valid manual request
- **WHEN** an administrator submits an empty build request to the versioned admin endpoint
- **THEN** the validated response identifies the durable queue receipt and target version

#### Scenario: Arbitrary build override supplied
- **WHEN** a request includes a command, path, environment, or arbitrary argument field
- **THEN** contract validation rejects the request before enqueueing work

### Requirement: Admin build failure DTOs expose closed reasons and safe entry paths
Admin build history and detail SHALL retain optional `error` as a closed failure reason under the site-build diagnostic vocabulary and SHALL add optional `errorPath` carrying only a source-relative entry under the builder diagnostic path contract. `errorPath` SHALL be absent unless `error` is a source reason. Shared runtime validation and generated OpenAPI SHALL describe the same constraints. Existing build IDs, lifecycle, reason, target version, requester and timestamps SHALL retain their shapes. No failure diagnostic SHALL include raw provider responses, commands, credentials, output, configured roots or absolute paths. Node and Worker SHALL use identical DTOs. Anonymous reads SHALL remain denied; admin, editor and viewer SHALL retain read access without configuration authority.

#### Scenario: Source failure in list and detail
- **WHEN** an authenticated reader requests history and detail for a failed or retrying source build
- **THEN** both return the persisted specific `error` and safe optional `errorPath` with the same build ID

#### Scenario: Existing reason-only record
- **WHEN** a stored build has a recognized error without a path
- **THEN** its DTO remains valid with `error` and no `errorPath`

#### Scenario: Invalid diagnostic payload
- **WHEN** a build DTO contains an unknown error, unsafe path, orphaned path, or a path attached to `install_failed`
- **THEN** shared contract validation rejects it

#### Scenario: Anonymous request
- **WHEN** an anonymous client requests build history or detail
- **THEN** the API returns the existing authentication error without diagnostic data

### Requirement: Admin build DTOs expose the seven-status lifecycle
Admin build history and detail DTOs SHALL validate `status` as exactly one of `pending`, `running`, `accepted`, `succeeded`, `failed`, `cancelled`, or `unknown`, in shared runtime validation and in generated OpenAPI. All other build fields, the build `error`/`errorPath` rules, and authorization SHALL be unchanged. Node and Worker SHALL return identical DTOs for identical persisted builds.

#### Scenario: New statuses are readable
- **WHEN** an authenticated reader requests history containing `accepted`, `cancelled`, and `unknown` builds
- **THEN** each DTO validates and carries its status, provider ID when present, and completion time

#### Scenario: Unsupported status
- **WHEN** a build DTO carries a status outside the seven values
- **THEN** shared contract validation rejects it

### Requirement: Admin build DTOs expose tracking progress and reasons
Admin build history and detail DTOs SHALL accept optional `providerStage` as one of `queued`, `initialize`, `clone_repo`, `build`, or `deploy` and optional `providerCheckedAt` as an ISO timestamp, in shared runtime validation and generated OpenAPI. The closed `error` vocabulary SHALL include `provider_build_failed`, `provider_deploy_failed`, `provider_cancelled`, `provider_skipped`, `tracking_forbidden`, `tracking_not_found`, `tracking_rejected`, `tracking_timeout`, and `tracking_unconfigured`, none of which may carry `errorPath`. An unrecognized stored stage SHALL be omitted. Node and Worker SHALL return identical DTOs, and no DTO SHALL contain provider response data or credentials.

#### Scenario: Tracked build detail
- **WHEN** an authenticated reader requests a tracked build at the build stage
- **THEN** the DTO carries status `running`, its provider ID, `providerStage: "build"`, and `providerCheckedAt`

#### Scenario: Invalid stage
- **WHEN** a build DTO carries `providerStage: "upload"`
- **THEN** shared contract validation rejects it

### Requirement: Admin session and email contracts are closed and validated
The shared contracts SHALL define a closed permission picklist containing
exactly `content:read`, `content:write`, `content:publish`, `content:purge`, `media:write`,
`users:manage`, and `settings:manage`. They SHALL also define an admin
session-summary DTO with a strict `user` object (`id`, `email`, optional
`displayName`, and `role`) and a `permissions` array of unique picklist values.
The admin settings-status DTO SHALL gain a required `email` object with
`provider` from `none`, `log`, `smtp`, `resend`, `cloudflare` and a `from`
sender address present exactly when the provider is not `none`. The email-test
result DTO SHALL be either `{ status: "sent" }` or
`{ status: "failed", reason }` with a reason from `not_configured`,
`invalid_message`, `rejected`, `rate_limited`, `unavailable`. These DTOs SHALL
reject unknown fields and SHALL contain no credentials, hosts, ports, keys, or
provider error text. The generated OpenAPI document SHALL include them.

#### Scenario: Session summary carries an unknown permission
- **WHEN** a session-summary payload lists a permission outside the closed
  picklist
- **THEN** contract validation rejects the payload

#### Scenario: Status reports no provider
- **WHEN** the settings-status payload reports email provider `none` with a
  `from` address
- **THEN** contract validation rejects the payload

#### Scenario: Email test fails
- **WHEN** a test send fails because the provider quota is exceeded
- **THEN** the validated result is `{ status: "failed", reason: "rate_limited" }`

#### Scenario: New permission is session-specific
- **WHEN** the session API returns default admin and editor summaries
- **THEN** only the administrator's validated permissions contain `content:purge`

### Requirement: Account lifecycle DTOs are closed and validated
The shared contracts SHALL define strict DTOs for:

- invitation create (`email`, `role`) and resend requests;
- invitation records (`id`, `email`, `role`, `invitedBy` display name,
  `createdAt`, `expiresAt`, `state` from `pending`, `expired`);
- the invitation issue result (the record, the delivery outcome, and an
  optional `link`);
- public invitation inspect (`token`) and accept (`token`, `password`, optional
  `displayName`) requests, and their results;
- password-reset request (`email`) and confirm (`token`, `password`) requests;
- the administrator reset result (delivery outcome and optional `link`);
- the account profile update (`displayName`) and password change
  (`currentPassword`, `newPassword`, `signOutOtherSessions`) requests;
- session records (`id`, `createdAt`, `lastActiveAt`, `browser`, `os`,
  `current`) and the revocation result (`revoked` count).

Tokens SHALL be 43-character base64url strings, passwords 12 to 1024
characters, and display names 1 to 120 characters. Session records SHALL never
contain a token or IP address. The generated OpenAPI document SHALL include
these DTOs.

#### Scenario: Session record carries a token
- **WHEN** a session payload includes a `token` field
- **THEN** contract validation rejects it

#### Scenario: Short password
- **WHEN** an accept or reset-confirm request carries an 11-character password
- **THEN** validation fails with a field-level issue

### Requirement: Admin entry lifecycle endpoints are explicit
The admin API SHALL expose `POST /api/v1/admin/entries/:entryId/unpublish`,
`POST /api/v1/admin/entries/:entryId/revert`, and
`POST /api/v1/admin/entries/:entryId/duplicate` with strict Valibot request and
response contracts and OpenAPI descriptions. Unpublish SHALL accept an optional
`Idempotency-Key` with the publish key rules and SHALL respond `200` with the
admin entry after unpublication, an `unpublication` outcome of `unpublished` or
`replayed`, and a build-dispatch outcome that is `queued` with the target
version for a fresh unpublication and `not-dispatched` for a replay. Revert
SHALL respond `200` with the reverted admin entry. Duplicate SHALL respond
`201` with the new admin entry. Request bodies SHALL reject unknown keys.

#### Scenario: Unpublish response validates
- **WHEN** an administrator unpublishes a published entry
- **THEN** the response validates against the shared unpublish result contract
  with an entry that has no `published` snapshot, `unpublished`, and a queued
  build outcome

#### Scenario: Revert response validates
- **WHEN** an editor reverts a changed published entry with `If-Match`
- **THEN** the response is `200` with an admin entry whose draft revision equals
  its published revision

#### Scenario: Duplicate response validates
- **WHEN** an editor duplicates a collection entry
- **THEN** the response is `201` with a new admin entry that has no slug and no
  `published` snapshot

#### Scenario: Viewer is denied every lifecycle endpoint
- **WHEN** a viewer calls unpublish, revert, or duplicate
- **THEN** each returns `403` with `AUTHORIZATION_DENIED` and nothing changes

### Requirement: Admin media DTOs carry descriptive metadata
Every admin media DTO (list items, detail, upload, deletion, retry-deletion and
metadata update results) SHALL include the item's `alt` string, `caption`
string and `focalPoint` object `{x, y}` when each is set, and SHALL omit each
value that is not set. The values SHALL never be `null` in a response. Every admin media DTO SHALL
also include a required `tags` array of normalized tags in ascending order,
empty when the item has none. The
DTO's `updatedAt` SHALL keep millisecond precision, because it identifies the
version a writer edits.

#### Scenario: A described item is listed
- **WHEN** a viewer lists media that include an item with alt text and a focal
  point of `{x: 0.25, y: 0.75}` and no caption
- **THEN** that item's DTO contains `alt`, `focalPoint` with those coordinates,
    and no `caption` key, and its `tags` array lists its tags in ascending order
  or is empty

### Requirement: Admin media metadata update contract is explicit
The shared contract SHALL define the media metadata update request as a strict
JSON object with the optional keys `alt` (string or `null`, at most 1,000 code
points after trimming), `caption` (string or `null`, at most 2,000 code points
after trimming), `focalPoint` (`null` or a strict object with the finite
numbers `x` and `y`, each from 0 to 1 inclusive) and `tags` (an array of at
most 20 distinct normalized tags, each string at most 200 code points before
normalization, following the ASCII `[a-z0-9-]{1,40}` rules, replacing the complete set). The request SHALL contain at
least one key. Unknown keys, wrong types, out-of-range coordinates, over-long
text, control characters in `alt`, control characters other than line breaks
in `caption`, unpaired surrogates, invalid tags, more than 20 distinct tags and an empty object SHALL fail with `422`
`VALIDATION_FAILED` and JSON Pointer issue paths such as `/alt`,
`/focalPoint/x` or `/tags/3`.

The update SHALL require an `If-Match` header with exactly one strong entity
tag whose value is the item's `updatedAt` in Unix milliseconds, for example
`"1791647444998"`. A missing header, a weak tag, `*`, a list of tags or a
malformed tag SHALL fail with `422` `VALIDATION_FAILED` before the operation
reaches application code. The media detail response and the update response
SHALL carry the item's current tag in the `ETag` header.

The update result SHALL be `{media, build}`, where `media` is the updated
admin media DTO and `build` is the existing build dispatch outcome: `{status:
"queued", targetVersion}` when the update requested a site build, or `{status:
"not-dispatched"}` otherwise.

#### Scenario: A metadata update succeeds
- **WHEN** an editor sends `{"alt": "Red bicycle", "focalPoint": {"x": 0.5,
  "y": 0.3}}` with the item's current tag in `If-Match`
- **THEN** the API returns `200` with the updated media DTO, a build outcome,
  and an `ETag` header that differs from the submitted tag

#### Scenario: The precondition is missing or weak
- **WHEN** an editor sends a valid update without `If-Match`, or with
  `W/"1791647444998"`
- **THEN** the request fails with `422` `VALIDATION_FAILED` and nothing is
  updated

#### Scenario: An invalid body is rejected with pointers
- **WHEN** an editor sends `{"focalPoint": {"x": -0.1, "y": 0.5}, "title":
  "x"}`
- **THEN** the request fails with `422` `VALIDATION_FAILED` and issues at
  `/focalPoint/x` and `/title`

#### Scenario: A tags-only update
- **WHEN** an editor sends `{"tags": ["Birch", "ibiza"]}` with the current tag in `If-Match`
- **THEN** the API returns `200` with `tags` `["birch", "ibiza"]`, build `{status: "not-dispatched"}` and a new `ETag`

#### Scenario: An empty update is rejected
- **WHEN** an editor sends `{}` with a valid `If-Match` tag
- **THEN** the request fails with `422` `VALIDATION_FAILED`

### Requirement: Public content responses return published entries
Public page, collection-slug and path reads SHALL return `{entry, media}`, and
the public collection read SHALL return `{items, media, nextCursor?}`. The
build export SHALL return pages whose assembled content is
`{formatVersion, entries, records, globals, media, seo, version}`. Each public entry
SHALL be exactly `{id, modelKey, path, slug?, title, fields, blocks,
publishedAt, seo?}`, taken only from the entry's current published snapshot:

- `slug` SHALL be absent when the snapshot has none;
- `publishedAt` SHALL be the ISO-8601 UTC creation time of the published
  snapshot;
- `blocks` SHALL hold the visible blocks only, ordered by position, each as
  the public block DTO `{key, type, schemaVersion, position, anchor?,
  className?, settings, data}`.

A public block SHALL carry `anchor` and `className` only when set and SHALL
never carry `hidden`; both contract variants SHALL reject a public block that
carries a `hidden` key, because ignoring it would deliver hidden content. Contract validation SHALL treat a missing `settings` key
as `{}`; the API SHALL always send it. The export's `entries` SHALL contain
only routed entries, its `records` SHALL contain every published entry of a
route-less collection as a public record, and its first page's `globals` SHALL
contain every published global as a public global ordered by model key. The
API SHALL always send `globals` on the first page, and the first-page and
assembled export schemas SHALL require it. The API SHALL always send `records`
on every page; the strict page and assembled export variants SHALL require it,
and the tolerant variants SHALL treat a missing `records` as an empty list.

Public responses SHALL NOT contain `draft`, `published`, `model`, revision,
editor or other editorial keys. The strict contract variant SHALL reject
unknown keys. The tolerant variant SHALL remove them, so a tolerant parse
never yields an editorial key either. Both runtimes SHALL return the same
shape. Each public entry route and the build-export route SHALL document their
200 response schemas in the generated OpenAPI document.

#### Scenario: A published page is read
- **WHEN** a client reads a published page whose draft was changed after
  publication
- **THEN** the response is `{entry, media}` whose entry carries the published
  title, fields, ordered blocks, path and `publishedAt`, and no draft value or
  `draft` key appears

#### Scenario: A collection page is read
- **WHEN** a client reads one page of a published collection that has more
  entries
- **THEN** the response lists public entries under `items` with an opaque
  `nextCursor` and one `media` dictionary for the whole page

#### Scenario: A legacy-shaped payload is validated
- **WHEN** a client validates a payload that wraps an entry as
  `{entry: {draft, published, id, model}, path}`
- **THEN** both the strict and the tolerant variant reject it, because the
  required public entry keys are missing

#### Scenario: The export carries globals
- **WHEN** a build client reads the export of a site with a published page and
  a published global
- **THEN** the first page's `entries` contains the page only, its `globals`
  contains the global, and its `media` resolves the media of both

#### Scenario: An export without globals is validated
- **WHEN** a client validates a first-page payload that has no `globals` or
  no `seo` key
- **THEN** both the strict and the tolerant first-page variants and the
  assembled export schema reject it, because an export always carries both

#### Scenario: Public blocks carry the envelope without hidden blocks
- **WHEN** a client reads a published page whose snapshot holds a visible
  block with anchor `pricing` and settings `{align: "center"}` and a hidden
  block
- **THEN** `blocks` holds only the visible block with `anchor`, `settings` and
  no `hidden` key, and the export and global reads apply the same rule

#### Scenario: A public block without settings is validated
- **WHEN** a client validates a public block that has no `settings` key
- **THEN** validation succeeds and yields `settings: {}`, and a block that
  carries `hidden` is rejected by both the strict and the tolerant variant

#### Scenario: The export carries records
- **WHEN** a build client reads the export of a site with a published page,
  two published entries of the route-less `testimonials` collection and one
  unpublished `testimonials` draft
- **THEN** `entries` contains the page only, `records` contains the two
  published testimonials and no draft, and `media` resolves the media of all
  three

#### Scenario: A tolerant consumer reads an export without records
- **WHEN** a consumer validates a format 2 export page without `records` with
  the tolerant variant
- **THEN** validation succeeds with an empty `records` list, while the strict
  variant rejects the page

### Requirement: Each ordinary public content response observes one committed state

On Node and Cloudflare, each anonymous page, collection item by slug, by-path lookup, routed collection list, route-less record list and global read SHALL derive its complete response from one committed state observed during that request. When a republish replaces an existing snapshot and the requested resource remains published at the same address, the read SHALL succeed with the complete earlier or later representation. This guarantee covers resource identity, applicable path and slug, title, fields, publication time, SEO, visible blocks in order, delivered internal links and the public media dictionary. Waiting for the client to retry a missing snapshot, returning a spurious 404, and combining parts of different publications SHALL NOT satisfy the requirement.

For either list family, page membership, order, item contents, media and the presence and value of the continuation cursor SHALL agree with that same state under the existing limit and cursor rules. Each subsequent page request observes its own committed state.

#### Scenario: Republish keeps a route live

- **WHEN** an anonymous request reads a page or collection item while a republish at the same path changes fields, visible blocks, an internal link and referenced media
- **THEN** the first request returns 200 and its entire body equals the old or the new public body, including the publication timestamp and the corresponding media dictionary
- **AND** lookup by path and the corresponding page or collection-slug endpoint provide the same consistency guarantee

#### Scenario: A republished item moves across a page boundary

- **WHEN** a republish advances an item's publication time across a limited page boundary during a routed collection list or route-less record list request
- **THEN** the items, their order, media dictionary and next cursor all match the same pre-commit or post-commit page for that request, including on a continuation read

#### Scenario: A route-less global is republished

- **WHEN** a global remains published at its model key while a republish replaces a field, block and image
- **THEN** the request returns 200 with that global's complete old or new public representation and matching media

#### Scenario: A path actually moves or publication is withdrawn

- **WHEN** a republish moves an entry to a new path or an unpublish removes the requested publication while a client reads the old address
- **THEN** the request may return the complete prior representation or the established 404 according to the state observed, and a later read after the commit returns 404 at the old address if it remains absent

#### Scenario: Only the draft changes

- **WHEN** a writer changes fields, block order or media in a draft without publishing
- **THEN** anonymous reads continue to return the published body and omit draft-only content and media

### Requirement: Public content responses resolve referenced media
Every public content response SHALL carry a `media` object keyed by media ID
containing exactly one item for every media ID referenced by the returned
entries' published snapshots through their fields, their SEO group or their
visible blocks, according to the content reference projection, and no other
item. Media referenced only by hidden blocks SHALL NOT appear. Each item SHALL
be `{id, url, mimeType, width, height, alt, caption, focalPoint}` where `id`
equals its key, `url` is the public media URL built from the API's public base
URL, `width` and `height` are positive integers or `null`, `alt` and `caption`
are the media item's descriptive text or `null`, and `focalPoint` is
`{x, y}` with each value from 0 to 1 or `null`. Dictionary keys SHALL be
serialized in ascending code-unit order. Field and block values SHALL keep
storing media IDs. Responses SHALL never expose storage keys, filenames,
uploader identity or media lifecycle status. Contract validation SHALL reject a
dictionary item whose `id` differs from its key. The public media read SHALL
serve a media item only when a current published snapshot references it in
the same way.

#### Scenario: An entry references described media
- **WHEN** a published entry's image block references media with alt text,
  dimensions and a focal point
- **THEN** the response's `media` dictionary contains that ID with its public
  URL, MIME type, width, height, alt text, caption and focal point

#### Scenario: Media metadata is absent
- **WHEN** referenced media has no alt text, caption or focal point
- **THEN** its dictionary item carries `null` for each absent value

#### Scenario: Media used only by drafts
- **WHEN** an item is referenced only by an unpublished draft
- **THEN** no public response includes it in a `media` dictionary

#### Scenario: Media used only by hidden blocks
- **WHEN** an item is referenced only by a hidden block of a published
  snapshot
- **THEN** no public response includes it in a `media` dictionary and the
  public media read answers `404`

#### Scenario: Metadata of published media changes
- **WHEN** a writer edits the alt text of media referenced by a current
  publication and a build client revalidates the export with the former ETag
- **THEN** the API returns 200 with a new ETag and the export's `media`
  dictionary carries the new alt text

### Requirement: Global models have explicit admin and public contracts
The admin content-model DTO SHALL accept `kind: "global"` without `path` or
`route`, and contract validation SHALL reject a global model DTO carrying
either. Admin entry DTOs of a global SHALL carry `model: {kind: "global",
key}`. `GET /api/v1/public/globals/:modelKey` SHALL be an anonymous public read
returning `{global, media}`, where `global` is exactly `{id, modelKey, fields,
blocks, publishedAt}` from the global's current published snapshot, with the
block shape and ordering of public entries and no path, slug, title, draft or
editorial key, and `media` is the public media dictionary of that snapshot. The
route SHALL return `404 NOT_FOUND` when the key is malformed, names no
configured model, names a page or collection, or names a global without a
publication. Admin delete and duplicate requests for a global entry SHALL
return `409 CONTENT_PAGE_SINGLETON`. The route SHALL document its 200 response
schema in the generated OpenAPI document.

#### Scenario: A published global is read
- **WHEN** an anonymous client reads `/api/v1/public/globals/settings` after
  the `settings` global was published with a media field
- **THEN** the response is `{global, media}` with the published fields and
  ordered blocks, the publication time and the resolved media item, and no
  path, slug or title

#### Scenario: An unpublished or non-global key
- **WHEN** a client reads the globals route for an unpublished global, an
  unknown key, or the key of a published page
- **THEN** the response is `404 NOT_FOUND`

#### Scenario: A global model DTO
- **WHEN** an authenticated client lists content models including the
  `settings` global
- **THEN** its DTO has `kind: "global"` and no `path`, `route` or `listFields`

#### Scenario: Deleting a global over HTTP
- **WHEN** an administrator sends `DELETE /api/v1/admin/entries/:id` for a
  global entry
- **THEN** the response is `409 CONTENT_PAGE_SINGLETON` and the entry remains

### Requirement: SEO values have explicit admin and public contracts
Admin snapshot DTOs, both draft and published, SHALL carry
`seo: {title, description, image, canonical, noindex}` for entries of models
with SEO enabled. Unset values are `null` and `noindex` is a boolean. Entries
of other models SHALL omit the key. Create and save requests SHALL accept an
optional, nullable `seo` strict object whose keys are each optional:

- `title`, `description` and `canonical`: nullable strings;
- `image`: a nullable identifier;
- `noindex`: a boolean.

The request schema SHALL apply the shared SEO rules, so an invalid value fails
with `422 VALIDATION_FAILED` and an issue under `/seo`, and an unknown key is
rejected. Public entry DTOs (page, collection item, by-path, collection lists
and build-export `entries`) SHALL carry the same `seo` object for models with
SEO enabled and omit it otherwise. Public globals SHALL never carry `seo`.

#### Scenario: Read and save SEO in the admin
- **WHEN** an admin reads an entry of an SEO-enabled model whose draft has
  `{title: "Hello"}`
- **THEN** the draft DTO has `seo: {title: "Hello", description: null, image: null, canonical: null, noindex: false}`
- **WHEN** the client saves `seo: {canonical: "https://example.com/a"}`
- **THEN** the response draft has that canonical and every other SEO value is
  `null` or `false`

#### Scenario: Reject an invalid SEO request
- **WHEN** a save submits `seo: {canonical: "/a"}` or `seo: {title: 5}` or
  `seo: {keywords: "x"}`
- **THEN** the response is `422 VALIDATION_FAILED` with an issue under `/seo`

#### Scenario: Public entries carry SEO only for enabled models
- **WHEN** the export holds a published entry of an SEO-enabled model with no
  stored group and an entry of a model without SEO
- **THEN** the first carries `seo` with all values `null` and `noindex: false`,
  and the second has no `seo` key

### Requirement: Media usage DTOs name SEO image locations
The admin media usage location SHALL accept a third variant
`{source: "seo", field: "image", states}` alongside the field and block
variants, and admin media details SHALL report an SEO image usage with it.

#### Scenario: Usage of an SEO image
- **WHEN** media is used only as the published SEO image of one entry
- **THEN** its details list that entry with location
  `{source: "seo", field: "image", states: ["published"]}`

### Requirement: Admin block DTOs carry the block envelope
Admin draft and published snapshot DTOs SHALL return each block as
`{key, type, schemaVersion, position, anchor?, className?, hidden, settings,
data}`, carrying `anchor` and `className` only when set. Create and save
requests SHALL accept the same block shape with `anchor`, `className`,
`hidden` and `settings` optional; contract validation SHALL check the types,
the anchor format and the class-token format with the shared content rules,
and SHALL reject unknown block keys. Validation failures of the envelope SHALL
be reported as `422 VALIDATION_FAILED` issues at the block's envelope path.
Block-definition metadata in content model DTOs SHALL accept an optional
`settings` field map that satisfies the block settings rules and SHALL reject
a `settings` key on a definition that would not produce it. The generated
OpenAPI document SHALL describe the envelope.

#### Scenario: An old client saves without envelope values
- **WHEN** a client saves blocks with only `key`, `type`, `schemaVersion`,
  `position` and `data`
- **THEN** the save succeeds and the response blocks carry `hidden: false`
  and the declared setting defaults

#### Scenario: A malformed envelope is rejected
- **WHEN** a save submits a block with `hidden: "yes"`, an anchor `Top`, or an
  unknown block key `visible`
- **THEN** the request fails with `422` and an issue at that block's path, and
  no draft is written

#### Scenario: Block metadata carries settings
- **WHEN** the admin reads a model that allows a block declaring settings
- **THEN** the model's block-definition metadata includes `settings` with each
  setting's type, choices and default

### Requirement: Composite metadata and values cross existing REST boundaries
Model and block metadata schemas SHALL accept recursively validated group/list
descriptors and reject malformed, over-depth or cyclic definitions. OpenAPI
SHALL describe the recursive descriptor alternatives and bounds. Existing admin
request/response and public entry, global and export shapes SHALL carry groups
as objects and lists as arrays without item envelopes or new IDs; media values
SHALL stay IDs. Composite validation errors SHALL use exact JSON Pointer paths
under fields or block data. Media usage locations SHALL retain their existing
shape with nested pointer strings in `field` and unchanged scalar strings.
Public media dictionaries and eligibility SHALL include nested published model
and visible-block references and exclude draft-only and hidden-only references.
Existing response sanitization, header and concurrency contracts SHALL remain.

#### Scenario: Metadata round trip
- **WHEN** the API exposes a model containing nested groups/lists
- **THEN** its response passes the shared metadata contract and the recursive descriptor shape is documented in OpenAPI

#### Scenario: Precise error response
- **WHEN** an authorized save supplies invalid media data at images item index 2 in block index 0
- **THEN** the 422 validation envelope includes `/blocks/0/data/images/2/image`

#### Scenario: Nested usage location
- **WHEN** media is used in a group child of a draft list item
- **THEN** admin media detail reports its nested `field` pointer with the existing draft/published state representation

#### Scenario: Published nested media dictionary
- **WHEN** nested media is used by a published field or visible block and other media only by hidden blocks or drafts
- **THEN** public reads, globals and exports resolve only the publicly eligible IDs, without storage keys or uploader data

### Requirement: Placeholder metadata crosses validated recursive boundaries
Model and registered-block metadata, including block settings, SHALL transport supported optional placeholders at every allowed composite depth as JSON strings. Shared response validation and generated OpenAPI SHALL describe the supported kinds and reject malformed or misplaced placeholders. Public content values SHALL remain unchanged and SHALL NOT acquire descriptor metadata as stored content properties.

#### Scenario: Portable model and block guidance
- **WHEN** a model response or configuration metadata export contains nested model, block data and block settings fields with valid placeholders
- **THEN** clients validate the metadata without server code and retain all placeholder strings

#### Scenario: Forged unsupported placeholder
- **WHEN** a response carries a non-string placeholder or one on an unsupported descriptor kind at a nested depth
- **THEN** metadata validation rejects it before editable forms are rendered

### Requirement: Form layouts cross metadata boundaries as validated JSON
Shared model, group and block metadata schemas and converters SHALL retain optional `layout` and block `settingsLayout` with identical behavior on Node and Cloudflare. Schemas SHALL enforce the portable shape and references against each owner's field map, including nested list-item groups. Metadata without layouts SHALL retain its existing representation. Public/admin content mutation payloads and entry/build-export content values SHALL contain no layout or UI state. Existing content create/save revision, validation, authorization and route-conflict rules SHALL remain unchanged.

#### Scenario: Round-trip recursive metadata
- **WHEN** metadata includes model tabs, block sections, a settings layout and nested list-item group layouts
- **THEN** JSON serialization and shared schema parsing preserve their order and options without functions or infrastructure imports

#### Scenario: Refuse malformed metadata
- **WHEN** metadata supplies unknown fields, duplicate placement, an unsupported mode or invalid nested references
- **THEN** shared response validation rejects it at the correct owner

#### Scenario: Keep content transport unchanged
- **WHEN** a draft is created, saved or published using configured layouts
- **THEN** content DTOs retain existing paths and data shapes without layout keys or selected-tab state

### Requirement: Public read contracts have strict and tolerant variants
The shared contract SHALL define every public read representation in two
variants derived from one definition: public entry, public global, public
block, public media item, media dictionary, entry SEO value, export SEO
section, the page/slug/path, global and collection responses, the build export
and the error envelope.

- The **strict** variant SHALL reject any object key the contract does not
  define, at every depth. The API SHALL validate every public response with it
  before sending, and it SHALL be the variant the generated OpenAPI document
  describes.
- The **tolerant** variant SHALL accept and remove object keys the contract
  does not define, at every depth, so its output contains exactly the defined
  keys.

Both variants SHALL enforce the same required keys, value types, defaults and
value constraints, including timestamp, identifier, media-dictionary keying and
title-length rules. Consumer-owned JSON values (entry `fields`, block `data`
and block `settings`) SHALL pass through unchanged in both variants.

A public block carrying a `hidden` key SHALL be rejected by both variants,
not stripped. In the tolerant error envelope, `error.code` SHALL accept any
non-empty string;
the strict variant SHALL accept only the defined codes. Request schemas and
admin DTO schemas SHALL remain strict and SHALL have no tolerant variant.

#### Scenario: A newer server adds a key
- **WHEN** a public entry payload carries an additional top-level key, an
  additional key inside a block and an additional key inside a media item
- **THEN** strict validation rejects the payload, and tolerant validation
  succeeds and yields the payload without the three additional keys

#### Scenario: A required key is missing
- **WHEN** a public entry payload lacks `publishedAt`, or a media item lacks
  `url`
- **THEN** both the strict and the tolerant variant reject it

#### Scenario: A defined key has the wrong type
- **WHEN** a public block carries `position: "1000"` or a media item carries
  `width: -1`
- **THEN** both variants reject it

#### Scenario: Consumer-owned JSON is preserved
- **WHEN** a public block's `data` holds keys unknown to the contract
- **THEN** both variants return `data` with those keys unchanged

#### Scenario: A hidden block reaches a consumer
- **WHEN** a public entry, global or export payload holds a block with
  `hidden: true` or `hidden: false`
- **THEN** both the strict and the tolerant variant reject the payload

#### Scenario: A newer server reports a new error code
- **WHEN** an error envelope carries `code: "FUTURE_CONDITION"`
- **THEN** the tolerant envelope accepts it with that code, and the strict
  envelope rejects it

### Requirement: The build export is delivered in bounded keyset pages
`GET /api/v1/public/build-export` SHALL return one page of the export per
request. It SHALL accept two optional query parameters:

- `after`: an opaque cursor;
- `limit`: an integer from 1 to 100, default 100.

It SHALL reject any other query parameter, an invalid cursor or an invalid
limit with the shared validation error.

A request without `after` SHALL return the **first page**:
`{formatVersion, version, entries, records, globals, seo, media, nextCursor?}`.
A request with `after` SHALL return a **continuation page**:
`{formatVersion, version, entries, records, media, nextCursor?}`. A continuation page
SHALL carry neither `globals` nor `seo`.

Paging rules:

- `entries` SHALL be the routed public entries ordered by path, continuing
  strictly after the cursor's last path.
- `records` SHALL be the published entries of route-less collections ordered
  by model key and then entry ID. A page SHALL deliver records only after the
  last routed entry has been delivered, on that page or an earlier one, and
  SHALL continue strictly after the cursor's last record.
- The first page SHALL carry every published global and the export SEO
  section.
- `media` SHALL resolve exactly the media delivered by the entries, records
  and globals of that page.
- A page SHALL hold at most `limit` entries and records together. It SHALL
  end before an entry or record would raise the page's stored JSON above the
  server's fixed byte budget. A page SHALL nevertheless hold at least one
  entry or record whenever any remain after the cursor.
- `nextCursor` SHALL be present exactly when further entries or records
  remain.
- The cursor SHALL bind the published-state version of the page sequence and
  the last delivered path, or the model key and entry ID of the last
  delivered record. Clients SHALL NOT need to decode it.
- A continuation request whose cursor version differs from the current
  published-state version SHALL fail with HTTP 409 and
  `BUILD_EXPORT_VERSION_CHANGED`, with details
  `{expectedVersion, actualVersion}`.
- Every page of one sequence SHALL carry the same `formatVersion` and
  `version`.

Where other requirements describe the build export's entries, globals,
media or SEO section, that content SHALL be the union of the pages of one
sequence. The page schemas SHALL exist in strict and tolerant variants under
the same rules as the other public read representations. The API SHALL
validate every page with the strict variant before sending it. The assembled
export `{formatVersion, version, entries, records, globals, media, seo}` SHALL remain a
shared schema for consumers and tests.

#### Scenario: A small site fits one page
- **WHEN** a build client reads the export of a site with three published
  entries and one published global, without `after`
- **THEN** the first page holds the three entries ordered by path, the
  global, the SEO section and their media, and has no `nextCursor`

#### Scenario: A site spans several pages
- **WHEN** a site has 250 published entries and the client reads with the
  default limit, following `nextCursor`
- **THEN** it receives three pages with 100, 100 and 50 entries in ascending
  path order, without repetition, and only the last page has no `nextCursor`

#### Scenario: Large entries end a page early
- **WHEN** the next entries' stored JSON would exceed the page byte budget
  before `limit` entries are collected
- **THEN** the page ends after the last entry within the budget, and an entry
  that alone exceeds the budget is delivered alone on its own page

#### Scenario: Content is published between pages
- **WHEN** a client holds a cursor from a version-7 first page and a
  publication advances the published state to version 8
- **THEN** the continuation request fails with HTTP 409
  `BUILD_EXPORT_VERSION_CHANGED` and details
  `{expectedVersion: 7, actualVersion: 8}`

#### Scenario: Media are scoped to their page
- **WHEN** only an entry on the second page references a media item
- **THEN** the first page's `media` omits the item and the second page's
  `media` resolves it

#### Scenario: Invalid paging input is rejected
- **WHEN** a client sends `limit=0`, `limit=101`, an `after` cursor from a
  collection list, or an unknown query parameter
- **THEN** the API returns the shared validation error and reads no content

#### Scenario: Records continue after the routed entries
- **WHEN** a site has 150 routed entries and 80 records and the client reads
  with the default limit, following `nextCursor`
- **THEN** the first page holds 100 entries, the second holds the remaining 50
  entries followed by 50 records, the third holds 30 records, and records
  appear in model key and entry ID order without repetition

#### Scenario: A site with only records
- **WHEN** a site has no routed entries and three records
- **THEN** the first page holds empty `entries`, the three records, the
  globals and the SEO section, and has no `nextCursor`

### Requirement: Admin media deletion accepts a draft detach option

`DELETE /api/v1/admin/media/:mediaId` without detach SHALL keep ordinary deletion. With `detach=drafts` it SHALL support the following session-authenticated requests, each requiring both write permissions. Responses SHALL be validated against the published OpenAPI schemas.

| Query in addition to `detach=drafts` | Success | Meaning |
| --- | --- | --- |
| None | `200 {state:"drafts", drafts:[{entryId, expectedRevision}]}` for 1–50 distinct entries, or `202` with the deleting media DTO for zero uses | Admit the current set or queue an unused item |
| `step=entry&entryId=…&expectedRevision=…` | `200 {state:"entry-complete", entryId}` | The specified draft no longer uses this active item |
| `step=finish` | `202` with the deleting media DTO and `usageCount: 0` | The guarded deletion event committed |

Only `drafts` SHALL be valid for `detach`. Repeated protocol parameters, unsupported values, nonpositive or unsafe integer revisions, missing required entry arguments and illegal combinations (including step arguments without detach) SHALL return `422 VALIDATION_FAILED` at the offending or missing query field before application reads or writes. Existing session, origin and error contracts SHALL apply. A retained use at any step, published usage, excess usage or any use at finish SHALL return `409 MEDIA_IN_USE`. A stale revision of a still-using eligible draft SHALL return `409 CONTENT_REVISION_CONFLICT`, a denied permission `403 AUTHORIZATION_DENIED`, and missing or inactive media `422 CONTENT_INVALID_STATE`. A progress response SHALL never imply a queued deletion.

#### Scenario: A detaching deletion is accepted
- **WHEN** an editor requests detaching deletion for two draft-only entries, follows both returned entry steps and sends finish
- **THEN** the API returns a two-entry plan, two matching acknowledgments, then the existing `202` media DTO with status `deleting` and zero usage

#### Scenario: An unsupported detach value is rejected
- **WHEN** a client sends `detach=all` or repeats `detach`
- **THEN** the API returns `422 VALIDATION_FAILED` at `/detach` before application reads or writes

#### Scenario: An incomplete step cannot become an ordinary deletion
- **WHEN** a client sends `step=entry` without detach, or omits the expected revision from an entry step
- **THEN** the request fails validation and leaves media, drafts and outbox untouched

#### Scenario: Permissions expire between requests
- **WHEN** an admitted editor loses a required permission before an entry or finish request
- **THEN** that request returns the authorization refusal before accessing content or registering deletion work

#### Scenario: Bypass through a direct detach step
- **WHEN** a writer directly requests a detach step while a retained draft references the image
- **THEN** the response is `409 MEDIA_IN_USE` and no draft is edited

### Requirement: Admin internal link queries and receipts are strict and bounded
The authenticated API SHALL expose:
- `GET /api/v1/admin/link-targets` with optional `modelKey`, `status`, `search`
  (at most 100 characters), `after` and `limit` (1–50, default 20);
- `POST /api/v1/admin/link-targets/resolve` with `{ids}` containing at most 200
  distinct valid IDs, returning statuses keyed by ID without per-ID requests;
- `GET /api/v1/admin/entries/:entryId/link-impact` with `action` (`delete` or
  `unpublish`), `after` and `limit` (1–50, default 20); its location-page mode
  SHALL instead accept `sourceEntryId`, `snapshotId` and `locationsAfter` with
  `action`/`limit`, rejecting a mixture of source-page and location-page cursors.
Search SHALL be a documented normalized title-prefix search, not a site-wide
substring scan. Picker targets SHALL expose ID, model key/kind, display title,
publication status and current published path when present; globals and
entries of route-less collections SHALL be excluded, also when `modelKey`
names a route-less collection. Resolver states SHALL be `published`, `unpublished`, `missing` and
`non-routable`, without fabricating a missing title; globals and entries of
route-less collections SHALL resolve as `non-routable`.
`status` SHALL accept only `published` or `unpublished`; omission SHALL include
both. Source-page responses SHALL use `mode: sources`, at most the requested
groups and at most 10 initial locations per group with `nextLocationsCursor`.
Location-page responses SHALL use `mode: locations` with at most `limit`
locations and their continuation. Receipts/cursors SHALL be at most 4096
characters. Search comparison SHALL trim the prefix and be ASCII case-insensitive
with non-ASCII characters matched exactly; SQL wildcard characters SHALL be
literal input rather than expanding the search.
Impact SHALL expose source groups by current snapshot phase/visibility, exact
locations through bounded location cursors, `hasPublishedUsages`, an opaque
impact receipt and continuation cursors. Both entity and location pages SHALL
be bounded. Cursors/receipts SHALL bind target, action and dependency revision;
an outdated page SHALL return 409 `CONTENT_LINK_IMPACT_CHANGED` rather than mix
sets. All reads require `content:read`; unknown keys, bad limits, malformed IDs
or foreign cursors SHALL fail strict validation before content reads.

#### Scenario: A highly linked target
- **WHEN** a target has 1,000 source entities and one source has 200 locations
- **THEN** the API exposes all entities and locations through bounded pages without returning the complete graph in one response

#### Scenario: Batch resolver and viewer
- **WHEN** a viewer resolves 200 IDs in one valid request
- **THEN** it returns their permitted statuses in one response and grants no mutation permission

#### Scenario: Route-less entries are not picker targets
- **WHEN** an editor lists link targets without a model filter, or with
  `modelKey=testimonials` naming a route-less collection
- **THEN** no entry of a route-less collection is returned, and resolving the
  ID of a testimonial returns `non-routable` with its model key

### Requirement: Delete and unpublish accept an explicit link impact acknowledgment
Existing delete and unpublish requests SHALL accept optional
`linkImpact: {receipt, acknowledgePublishedLinks: true}` in their strict command
body. Delete alone SHALL also accept optional
`referenceImpact: {receipt, acknowledgeDraftReferences: true}` to acknowledge
external draft typed selections. Unpublish SHALL reject this delete-only
option. Each receipt SHALL identify its distinct purpose, and both options
SHALL be accepted together when both reviews are required. Delete SHALL retain its existing precondition transport, accepting an
optional strict JSON body without requiring one for unreferenced entries.
Unpublish SHALL retain its expected published snapshot and idempotency rules.
The receipt SHALL bind action, target, actor, existing target guards and incoming
dependency revision; it SHALL grant no authorization. Missing URL acknowledgment
when required for URL usages SHALL return 409 `CONTENT_LINKS_IN_USE`; a stale/cross-target/
cross-action receipt SHALL return 409 `CONTENT_LINK_IMPACT_CHANGED`. Validation
and authorization errors SHALL remain sanitized. A delivered published typed
usage SHALL take precedence over either acknowledgment and yield 409
`CONTENT_REFERENCES_IN_USE`. For deletion with draft typed usages a missing
acknowledgment SHALL return 409 `CONTENT_REFERENCE_REVIEW_REQUIRED`; a
stale or foreign reference acknowledgment SHALL return 409
`CONTENT_REFERENCE_IMPACT_CHANGED`. All failures SHALL leave storage unchanged. OpenAPI SHALL describe the
queries, DTOs, new issue/error codes and recovery.

#### Scenario: Legacy unreferenced request
- **WHEN** a valid existing client deletes or unpublishes an entry without a URL acknowledgment requirement, typed blocker or draft reference acknowledgment requirement and sends no new option
- **THEN** the command retains its existing response and precondition behavior

#### Scenario: A receipt cannot authorize another command
- **WHEN** a receipt for target A/unpublish is submitted for target B/delete
- **THEN** the request fails without any mutation

#### Scenario: Independent acknowledgments
- **WHEN** a target has incoming delivered URL links and draft typed usages, with no delivered published typed use
- **THEN** deletion requires both current reviews; supplying only the URL receipt fails to acknowledge the draft usages and supplying only the draft receipt fails to acknowledge the URLs

### Requirement: Published URL reference manifests describe only delivered locations
Published entry/global DTOs SHALL optionally carry `internalLinks`, an array of
`{sourceKey, area, pointer, targetId}` where area is `fields` or `data`.
New servers SHALL emit the array, including `[]`, on every returned
entry/global. Manifest locations SHALL exactly match canonical reference values
in delivered model/global URL fields and block data, excluding hidden blocks,
block settings and every other field kind. Values in `fields`, `data` and
`settings` SHALL remain authored values; reference tokens occur only at declared
ordinary URL locations in fields/data. No editorial metadata or target drafts SHALL
enter public responses. Strict and tolerant DTO variants SHALL validate the
known property, and a delivered export entry/global without it SHALL be
rejected.
Single public reads SHALL return only local manifests and SHALL NOT fetch target
entries recursively. SDK/site consumers SHALL resolve explicitly before href
output; a string's transport type alone SHALL NOT assert that it is an href.

#### Scenario: Public visibility boundaries
- **WHEN** a published global has a visible nested URL reference and a hidden block reference
- **THEN** its public manifest includes only the visible location and contains no draft title or hidden block data

#### Scenario: Public read is independent of target fan-out
- **WHEN** a page references 200 distinct entries
- **THEN** reading that page returns its local manifest without 200 target requests

### Requirement: Content contracts and projections are shared across transports
The existing content-model, entry-list, admin-entry, create-entry and
complete-draft representations SHALL have one runtime validation and JSON
projection definition consumed by REST and MCP. Protocol-specific wrappers
SHALL NOT redefine field/block descriptors, content aggregate constraints,
editor attribution, derived state, identifiers, revisions or stable error
classifications. An MCP schema representation SHALL be derived from the shared
runtime contracts and SHALL still use those contracts for actual validation;
protocol-library structural schema requirements SHALL NOT become a second
business schema. MCP arguments SHALL use typed JSON filters and explicit
revision values, while HTTP query/header parsing remains REST-specific. Both
SHALL normalize to the same application input. Existing REST paths, status
codes, response shapes, ETags, pagination/cursor semantics and OpenAPI SHALL
remain compatible.

#### Scenario: Additional supported descriptor metadata
- **WHEN** the shared model contract gains a supported descriptor option
- **THEN** REST and MCP expose and validate that option through the same definition

#### Scenario: Equivalent normalized draft input
- **WHEN** REST supplies a draft with a matching `If-Match` header and MCP supplies the same draft with explicit `expectedRevision`
- **THEN** both invoke the same application operation with the same normalized draft and revision

#### Scenario: Transport-only query syntax
- **WHEN** REST supplies its JSON-encoded filters query and MCP supplies the corresponding typed JSON object
- **THEN** both reach the same filter validation and bounded collection query without a separate MCP filter policy

### Requirement: Admin settings status includes safe MCP configuration
`GET /api/v1/admin/settings/status` SHALL retain its existing session and `settings:manage` authorization and fields, and SHALL include a required strict `mcp` object containing `enabled: boolean` and `endpoint: string`. `enabled` SHALL reflect the running deployment's parsed MCP configuration; `endpoint` SHALL be the canonical absolute `/mcp` URL derived from validated deployment configuration, including when disabled. Neither request headers nor browser location SHALL choose that URL. Node and Cloudflare SHALL expose the same contract. The authenticated status route SHALL remain available when MCP is disabled, without opening any disabled MCP-only route.

This summary SHALL report configuration, not successful OAuth, public reachability, or client connectivity. It SHALL include no credentials, account connections, private environment configuration, or token material, and SHALL require no external probe or OAuth issuance. Unknown configuration SHALL NOT be represented as confirmed disabled state.

#### Scenario: Enabled and disabled configurations
- **WHEN** an authorized administrator requests settings status on either supported runtime with MCP enabled or disabled
- **THEN** the response contains the corresponding boolean and canonical endpoint alongside the existing settings data

#### Scenario: Request headers suggest another URL
- **WHEN** an otherwise accepted settings request supplies forwarding headers naming another host or port
- **THEN** the response endpoint retains the configured origin and `/mcp` path

#### Scenario: Insufficient authority
- **WHEN** an unauthenticated caller, viewer, editor, or caller presenting only an MCP/build bearer token requests settings status
- **THEN** the existing authentication or authorization error is returned without disclosing the summary

#### Scenario: Status cannot be loaded
- **WHEN** the settings status request fails
- **THEN** the client receives the existing safe failure rather than a fabricated successful response containing `enabled: false`

### Requirement: Admin media upload accepts optional tags
`POST /api/v1/admin/media` SHALL accept, in addition to the single `file` part,
zero to 20 text parts named `tags`, each holding one tag of at most 200 code
points before normalization. Any other part name, a file part named `tags`, an
invalid tag or more than 20 distinct normalized tags SHALL fail with `422`
`VALIDATION_FAILED` and a pointer `/tags/<index>` before any object is stored.
The created media DTO SHALL contain the normalized tags. Existing upload
limits, verification and responses SHALL be unchanged when no `tags` part is
sent. The generated OpenAPI document SHALL describe the multipart fields.

#### Scenario: Upload with tags
- **WHEN** an editor uploads a PNG with `tags` parts `Project-A` and `project-a`
- **THEN** the API returns `201` with `tags` `["project-a"]`

#### Scenario: Upload with an invalid tag stores nothing
- **WHEN** an editor uploads a valid image with a `tags` part containing a comma
- **THEN** the API returns `422` with pointer `/tags/0` and no media item or object exists afterwards

### Requirement: Admin media tag catalog is a bounded read
`GET /api/v1/admin/media/tags` SHALL require an authenticated session with
`content:read` and SHALL accept optional `q` (a tag prefix, normalized like a
tag, at most 40 code points after normalization), `limit` (1–100, default 50)
and `after`. It SHALL return `{items: [{tag, count}], nextCursor?}` in ascending
tag order, where `count` is a positive integer. A cursor SHALL be accepted only
with the same normalized `q`. Invalid parameters SHALL fail with `422`
`VALIDATION_FAILED` and a pointer naming the parameter. Node and Cloudflare SHALL
expose the same contract, and the generated OpenAPI document SHALL describe it.
The route SHALL be unavailable to MCP and build tokens.

#### Scenario: List tags with counts
- **WHEN** a viewer requests the catalog on a library with `birch` on four items and `ibiza` on two
- **THEN** the response lists `{tag: "birch", count: 4}` then `{tag: "ibiza", count: 2}`

#### Scenario: Unauthorized or token caller
- **WHEN** an unauthenticated caller, or a caller presenting only a build or MCP token, requests the catalog
- **THEN** the API refuses it with the existing authentication failure and returns no tags

### Requirement: Import-token contracts reveal the secret only once
The shared contracts SHALL define a strict import-token DTO with `id`, `name`,
`tokenPrefix`, `capabilities` (`["content:import"]` or
`["content:import", "content:publish"]`), `createdAt`, `expiresAt`, optional
`lastUsedAt` and `revokedAt`, and `createdBy` with the creator's `id`, `email`
and optional `displayName`. A creation request SHALL be a strict object with
`name` (1 to 120 characters), `expiresInDays` (an integer from 1 to 7) and
optional boolean `allowPublish` defaulting to `false`. The creation response
SHALL be the DTO plus `token`; list and revocation responses SHALL never
contain the plaintext or its verifier. The list SHALL be `{items}` ordered by
creation time, newest first. Timestamps SHALL use the shared ISO
representation. Build-token DTOs SHALL be unchanged.

#### Scenario: Creation request with an out-of-range lifetime
- **WHEN** a client submits `{"name": "Import", "expiresInDays": 30}`
- **THEN** the API returns `422` `VALIDATION_FAILED` with the pointer `/expiresInDays`

#### Scenario: Listed token carries no secret
- **WHEN** a client validates an import-token list response that includes a `token` property
- **THEN** contract validation rejects the payload

### Requirement: The import-credential description is closed and validated
`GET /api/v1/admin/import-credential` SHALL return a strict object with
`token`, the import-token DTO of the presented credential without plaintext,
and `permissions`, the actor's effective permissions after attenuation and the
current role, in the domain's permission order. The response SHALL carry
`cache-control: no-store`.

#### Scenario: Publishing credential of an administrator
- **WHEN** an administrator's publishing import credential reads its description
- **THEN** `permissions` is `content:read`, `content:write`, `content:publish` and `media:write` and the response is not cacheable

### Requirement: Admin entry lists accept an exact slug parameter
The admin entry-list route SHALL accept an optional `slug` parameter. It SHALL
be a slug of at most 100 characters matching `^[a-z0-9]+(?:-[a-z0-9]+)*$` and
SHALL be accepted only for collection models. It SHALL restrict the page and
the per-status totals to entries whose current draft slug equals the value
exactly, combined with every other list parameter by AND; a published slug
that differs from the current draft slug SHALL NOT match. An invalid value, or
any `slug` for a page or global model, SHALL return `422` `VALIDATION_FAILED`
with the pointer `/slug` and no list content. A continuation cursor SHALL be
accepted only with the same `slug` that produced it. The generated OpenAPI
document SHALL describe the parameter.

#### Scenario: Look up a collection entry by slug
- **WHEN** a client requests `GET /api/v1/admin/models/posts/entries?slug=hello-world`
- **THEN** the page contains exactly the entries whose current draft slug is `hello-world`, and a draft with slug `hello-world-2` or a title containing `hello world` is excluded

#### Scenario: Slug on a page model
- **WHEN** a client requests `?slug=home` for a page model
- **THEN** the API returns `422` with the pointer `/slug`

### Requirement: Admin media lists accept a content-hash parameter
The admin media-list route SHALL accept an optional `sha256` parameter of
exactly 64 lowercase hexadecimal characters. It SHALL restrict the page to
`active` items whose recorded hash equals the value, combined with every other
media-list parameter by AND; items without a recorded hash SHALL never match.
An invalid value SHALL return `422` `VALIDATION_FAILED` with the pointer
`/sha256`. A continuation cursor SHALL be accepted only with the same `sha256`
that produced it. Admin media DTOs SHALL carry optional `sha256`, absent when
no hash is recorded. Public media DTOs, media usage DTOs and the build export
SHALL NOT carry it. The generated OpenAPI document SHALL describe the
parameter and field.

#### Scenario: Find an uploaded file by hash
- **WHEN** a client requests `GET /api/v1/admin/media?sha256=<hash of an uploaded file>`
- **THEN** the page contains the active items with that hash, each DTO carrying the same `sha256`

#### Scenario: Uppercase hash is refused
- **WHEN** a client sends a 64-character hash with uppercase letters
- **THEN** the API returns `422` with the pointer `/sha256`

#### Scenario: Public delivery is unchanged
- **WHEN** a public reader or a build reads a published entry that references hashed media
- **THEN** the media representation carries no `sha256`

### Requirement: Field visibility crosses metadata boundaries as validated JSON
Shared model, group and block metadata schemas and converters SHALL retain
optional `visibility` at model, group (including nested list-item groups at
every allowed depth) and block-data positions with identical behavior on Node
and Cloudflare. Validation SHALL apply the `conditional-fields` load-time
rules against each owner's field map and SHALL accept metadata only when it
equals its own normalization. Generated OpenAPI SHALL describe `visibility`
on content models, group field metadata and block metadata as a map of
`{ field, values }` rules without additional properties, and SHALL state that
a hidden field is not required, is validated and retained as a draft value,
and is omitted from published snapshots, public reads and build exports.
Block settings metadata SHALL keep `settingsVisibility` unchanged. Metadata
without visibility SHALL retain its existing representation. Content mutation
payloads, entry DTOs and build-export values SHALL acquire no visibility keys
or computed visibility state; published values SHALL omit hidden targets
without changing DTO shapes.

#### Scenario: Round-trip recursive visibility
- **WHEN** a model response contains model-level rules, block data rules and rules inside a list-item group
- **THEN** shared schema parsing and JSON serialization preserve them unchanged

#### Scenario: Forged invalid rule
- **WHEN** a response carries a rule with an unknown controller, a chain, an undeclared option or an extra property at any owner
- **THEN** metadata validation rejects it before editable forms are rendered

#### Scenario: Content transport unchanged
- **WHEN** a draft with conditional fields is created, saved or read
- **THEN** content DTOs keep existing paths and shapes, including retained hidden values, without visibility metadata

#### Scenario: Published values validate without hidden targets
- **WHEN** a public entry read or build export page omits a required target that its controller hides
- **THEN** the shared public DTO schemas and the SDK accept the response

#### Scenario: OpenAPI documents published omission
- **WHEN** the generated OpenAPI document is inspected
- **THEN** the `FieldVisibility` schema description states that hidden values are retained in drafts and omitted from published content

### Requirement: OpenAPI descriptor schemas match the shared descriptor normalizer

Generated OpenAPI field descriptor schemas (`FieldDefinition`,
`GroupFieldDefinition`, `ListFieldDefinition`, the block setting alternatives
of `BlockMetadata`) SHALL be derived from the field type capability
declaration of `field-descriptors`: the documented kinds, which kinds carry
`placeholder`, the JSON type of each `defaultValue` and the block setting
kinds. They SHALL document every descriptor property that shared metadata
validation accepts: URL fields SHALL document optional `embedProviders` as a
nonempty unique array of `youtube` and `vimeo`, group fields and
`BlockMetadata` SHALL document optional `layout`, and `BlockMetadata` SHALL
document optional `settingsLayout`, through one `FormLayout` schema with mode
`sections` or `tabs` and nonempty groups of key, label, optional description
and nonempty field keys. Semantic constraints that JSON Schema cannot express
(length and range ordering, default conformance, option uniqueness with
presentation, layout references to sibling fields, composite depth) SHALL
remain enforced by shared runtime validation and SHALL stay described in
schema descriptions.

For a corpus that contains, for every field kind, a descriptor with every
option that kind accepts and descriptors with an unknown property, an option
of another kind or a wrongly typed default, the OpenAPI descriptor schema
and the shared normalizer SHALL accept and reject the same descriptors.
Runtime validation, response shapes and every other generated OpenAPI schema
SHALL remain unchanged.

#### Scenario: Provider-restricted URL metadata is documented

- **WHEN** a model response contains a URL field with `embedProviders:
  ["youtube"]` and a group with a `tabs` layout
- **THEN** the response passes shared metadata validation and validates
  against the generated `FieldDefinition` and `GroupFieldDefinition` schemas

#### Scenario: Schema and normalizer agree on the corpus

- **WHEN** the descriptor corpus derived from the capability declaration is
  checked against both the OpenAPI descriptor schema and the shared
  normalizer
- **THEN** each descriptor receives the same accept or reject verdict from
  both, including rejection of a placeholder on a boolean field and of
  `embedProviders` on a text field

#### Scenario: Unrelated OpenAPI output is unchanged

- **WHEN** `apps/api/openapi/api-v1.json` is regenerated
- **THEN** its diff is limited to the field descriptor schemas,
  `BlockMetadata` and the new `FormLayout` schema

### Requirement: Contract projections cover their application results
Every contracts projection input that mirrors an application result SHALL be
checked against that result when the code is built. This covers the content
model, collection list options, entry summary, import token, media
metadata, media detail, media usage location, public entry, public media,
public global and build-export page. The set of checked pairs SHALL be total:
every type that the contracts package exports with a name ending in `Source`
SHALL appear in the checks, so a new projection input cannot be added without
one. The check SHALL require that:

- the application result is assignable to the projection input;
- every property of the application result is a property of the projection
  input or is named in a declared list of intentionally omitted properties
  (for example a media item's private storage key);
- every property of the projection input exists on the application result;
- a property optional on one side is optional on the other;
- nested object and array-element shapes (the content model's `seo` and
  `seoDefaults`, and the media detail's `usage` items) satisfy the same
  rules.

The content model projection SHALL map every property of its input to the
content model DTO. Its mapped properties SHALL equal the properties of the
content model DTO schema, so a new optional model property cannot be
accepted by the schema while being dropped from discovery responses on REST
or MCP. Existing DTO shapes, values and OpenAPI SHALL remain unchanged.

#### Scenario: A new application property is caught at build time
- **WHEN** a maintainer adds an optional property to a discovered content
  model without adding it to the contracts projection input
- **THEN** typechecking fails and names the content model pair until the
  property is projected or declared as intentionally omitted

#### Scenario: A property the application already returns is declared
- **WHEN** content model discovery returns conditional-field `visibility`
- **THEN** the application result type declares `visibility`, and REST and
  MCP discovery responses contain the same normalized `visibility` as before

#### Scenario: The content model projection matches its schema
- **WHEN** the content model DTO schema gains or loses a property
- **THEN** a contracts test fails until the projection maps exactly the
  schema's properties

#### Scenario: Private storage data stays out of public media
- **WHEN** a public media projection input is checked against stored media
  metadata
- **THEN** every other stored property, including the storage key,
  filename, tags, hash, size, status, timestamps and attribution, is listed
  as intentionally omitted, and public media responses do not contain them

#### Scenario: A new projection input must be checked
- **WHEN** a maintainer exports a new `…Source` type from contracts without a
  mirror check
- **THEN** the test-utils check fails and names the unchecked type

#### Scenario: A nested property drifts
- **WHEN** the application adds a property to a media usage location or to a
  model's SEO configuration without adding it to the projection input
- **THEN** typechecking fails and names the nested pair

### Requirement: One error model maps failures through one classification table
Every portable failure raised by content rules, configuration, domain rules,
application use cases, shared contracts, persistence adapters and runtime
adapters SHALL carry a stable machine-readable code through one shared error
base. This includes:

- stale configuration-synchronization plans (`CONFIGURATION_SYNC_STALE`);
- object-storage failures (`STORAGE_UNAVAILABLE`);
- runtime configuration failures (`RUNTIME_CONFIGURATION_INVALID`);
- invalid request precondition headers, which are contract validation
  failures.

**Classification.** One shared classifier SHALL own the mapping from failure
to transport envelope for every transport:

- validation failures carrying issues SHALL map to `422 VALIDATION_FAILED`
  with their issues;
- any other failure whose code is a documented transport code SHALL map to
  that code's single status and sanitized message;
- every other failure, including configuration, block-definition,
  block-migration, stale-synchronization, storage, runtime-configuration and
  internal-invariant failures and errors without a code, SHALL map to `500
  INTERNAL_ERROR` with the generic message.

The documented status and code pairs SHALL be exactly:

| Status | Codes |
|---|---|
| `422` | `VALIDATION_FAILED`, `CONTENT_INVALID_STATE` |
| `401` | `AUTHENTICATION_REQUIRED` |
| `403` | `AUTHORIZATION_DENIED` |
| `400` | `INVALID_CREDENTIALS` |
| `404` | `NOT_FOUND` |
| `410` | `INVITATION_INVALID`, `RESET_INVALID` |
| `413` | `PAYLOAD_TOO_LARGE` |
| `429` | `RATE_LIMITED` |
| `409` | `BUILD_EXPORT_VERSION_CHANGED`, `CONFLICT`, `CONTENT_LINKS_IN_USE`, `CONTENT_LINK_IMPACT_CHANGED`, `CONTENT_MODEL_CARDINALITY_CONFLICT`, `CONTENT_NOT_PUBLISHED`, `CONTENT_PAGE_SINGLETON`, `CONTENT_PUBLISHED_IMMUTABLE`, `CONTENT_REFERENCES_IN_USE`, `CONTENT_REFERENCE_REVIEW_REQUIRED`, `CONTENT_REFERENCE_IMPACT_CHANGED`, `CONTENT_REVISION_CONFLICT`, `CONTENT_ROUTE_CONFLICT`, `LAST_ADMIN_PROTECTED`, `MEDIA_IN_USE`, `MEDIA_UPDATE_CONFLICT` |

**Preserved details and headers.**

- An exhausted account or request limit SHALL keep its `Retry-After` header of
  at least one whole second. The classifier SHALL be the only producer of the
  `429 RATE_LIMITED` envelope and its header for non-protocol paths, including
  the request rate-limit middleware.
- A stale build export SHALL keep its documented version details.
- In authenticated reference validation responses, bounded actionable graph
  evidence SHALL follow the entry-reference-fields contract; other issue and
  public-error response shapes SHALL retain their current behavior.
- A block order failure SHALL keep its bounded ordering message.
- An authentication failure SHALL keep its `WWW-Authenticate` challenge
  header.
- No envelope SHALL expose the internal message of a failure the table does
  not mark safe.

**Code preservation.**

- A persistence or runtime layer that re-throws expected failures SHALL
  preserve every failure carrying the shared base, not only domain failures,
  so its code reaches the classifier unchanged.
- The server SHALL recognize an authorization failure by its code.
- The server SHALL only catch the contract validation failure of a header
  parser, and SHALL let any other failure reach the classifier.

**Pinned matrix.** The status, code, message, details and headers the REST API
returns for each previously supported failure SHALL equal those it returned before this
requirement, except that an unexpected failure while submitting browser setup
is reported as `500 INTERNAL_ERROR` instead of `404`, and a request without
a credential that resolves to an actor is reported as `401
AUTHENTICATION_REQUIRED` instead of `403 AUTHORIZATION_DENIED`. A repository test SHALL
pin that matrix for every portable error class the shared and runtime packages
export.

#### Scenario: An account failure is classified from its code
- **WHEN** an account operation fails because an invitation has expired
- **THEN** the API returns status `410` with code `INVITATION_INVALID` and the
  sanitized invitation message, exactly as before

#### Scenario: A rate-limited account operation keeps its retry hint
- **WHEN** a sensitive account operation is refused because its limit is
  exhausted with 1.2 seconds remaining
- **THEN** the API returns status `429` with code `RATE_LIMITED` and the header
  `Retry-After: 2`

#### Scenario: The request rate limiter uses the classifier
- **WHEN** the request rate-limit middleware refuses a non-protocol request
  with 30 seconds remaining
- **THEN** the API returns the classifier's `429 RATE_LIMITED` envelope with
  `Retry-After: 30`, identical to a use-case rate-limit failure

#### Scenario: A configuration failure is internal
- **WHEN** a request reaches a block definition or configuration failure
- **THEN** the API returns status `500` with code `INTERNAL_ERROR` and the
  generic message, without the definition detail

#### Scenario: An internal invariant failure is sanitized
- **WHEN** a media binary request finds that the stored object is unavailable
- **THEN** the API returns status `500` with code `INTERNAL_ERROR` and the
  generic message, without the storage key or internal message

#### Scenario: A lower-layer failure keeps its code
- **WHEN** a persistence write raises an internal invariant failure or an
  account failure inside a pass-through guard
- **THEN** the failure reaches the classifier with its own code instead of
  `CONTENT_INVALID_STATE`

#### Scenario: An invalid precondition header is a validation failure
- **WHEN** a client sends `If-Match: W/"3"` to a mutation that requires a
  strong revision
- **THEN** the API returns `422 VALIDATION_FAILED` with the existing message,
  and an unrelated failure inside the same handler is not converted to a
  validation failure

#### Scenario: The matrix covers every exported error class
- **WHEN** a shared or runtime package exports a new error class that the
  status matrix does not list
- **THEN** the repository test fails and names that class

#### Scenario: A missing credential is classified as authentication
- **WHEN** an admin route is requested without a session
- **THEN** the API returns status `401` with code `AUTHENTICATION_REQUIRED`,
  the sanitized authentication message and a `WWW-Authenticate` header

#### Scenario: A missing permission stays an authorization denial
- **WHEN** a viewer requests an operation that needs `content:publish`
- **THEN** the API returns status `403` with code `AUTHORIZATION_DENIED`

### Requirement: Protected operational lists use opaque cursor pages
`GET /api/v1/account/mcp-connections`, `GET /api/v1/admin/users`,
`GET /api/v1/admin/invitations` and `GET /api/v1/admin/site-builds` SHALL
accept optional `after` and `limit` query parameters. Omitting `after`
starts a traversal. Each response SHALL contain `items` and SHALL include
`nextCursor` exactly when at least one further row exists at the time of
the read. The client SHALL be able to pass that string verbatim as `after`
on the same list, with any supported page size. The last page, including
an empty page, SHALL omit `nextCursor`. User pages SHALL also contain
`total` (all accounts) and `disabledCount` (all disabled accounts)
measured in the same read as the page and independently of its cursor.

Every continuation SHALL be bounded to at most 4,096 characters and
scoped to its list. An OAuth connection continuation SHALL also be scoped
to the authenticated owner. Malformed, unsupported and out-of-scope
continuations, including prior raw OAuth grant IDs, SHALL return the same
value-free `422 VALIDATION_FAILED` issue at `/after` to an authorized
caller. A user cursor whose boundary account is gone SHALL return that
same issue. Permissions SHALL be checked for each request and a cursor SHALL
confer no authority. Each endpoint SHALL preserve the items' existing
safe DTOs and eligibility rules.

#### Scenario: A full page is also the last page
- **WHEN** exactly two invitations qualify and a permitted caller requests
  `limit=2`
- **THEN** both invitations are returned, with the continuation omitted

#### Scenario: A viewer traverses more than 100 builds
- **WHEN** a signed-in viewer follows the build continuations through
  a static history of 105 builds
- **THEN** all 105 records are reachable exactly once in newest-first
  order under the existing session read permission

#### Scenario: Counts cover all users
- **WHEN** a page returns one enabled user and a disabled user falls on a
  different page
- **THEN** `total` includes both users and `disabledCount` includes the
  disabled user independently of the returned items

#### Scenario: A foreign continuation is rejected
- **WHEN** a permitted caller submits a build cursor to the invitation
  list, or submits another user's connection cursor to the connection list
- **THEN** the operation returns `422 VALIDATION_FAILED` at `/after`
  without echoing the cursor or disclosing any protected rows

#### Scenario: A reader lacks the required authority
- **WHEN** a caller without a session or without the required permission
  requests a continuation page
- **THEN** the request receives the existing sanitized authentication or
  authorization failure and performs no protected list read

#### Scenario: The boundary user has been removed
- **WHEN** a user page's boundary account is removed before the next
  request
- **THEN** the continuation returns the same invalid-cursor response and
  the list remains available from the first page

### Requirement: Admin list page limits have one bound
Admin entry, media, user, invitation, site-build and OAuth connection lists,
and MCP `list_entries`, SHALL use one shared integer limit contract across
request validation, dispatch and published schemas. The supported range
SHALL be 1 to 100, with a default of 50 when omitted. REST SHALL accept
canonical positive decimal query text and MCP SHALL accept a JSON number.
Out-of-range or invalid values SHALL produce a value-free
`VALIDATION_FAILED` issue at `/limit` before a list read. REST SHALL return
`422` and MCP SHALL use its existing tool failure envelope. The OpenAPI
document SHALL describe the REST input and the MCP tool schema SHALL
describe the numeric input with the same bounds and default.

Bounded reads with their own declared limits SHALL retain their contracts,
including the build export (1–100, default 100), internal-link pages
(1–50, default 20) and the media tag catalog (1–100, default 50).

#### Scenario: OpenAPI and the server agree
- **WHEN** a client inspects any of the listed REST operations and the
  MCP `list_entries` tool declaration
- **THEN** the descriptions advertise 1–100 and default 50, with decimal
  text in the REST query and an integer in the tool arguments

#### Scenario: An over-large page is refused
- **WHEN** an authorized caller requests an admin entry or media list with
  `limit=101` or `limit=500`
- **THEN** the API returns `422 VALIDATION_FAILED` at `/limit` without
  running a list query or echoing the submitted value

#### Scenario: Invalid transport values are refused
- **WHEN** an authorized caller submits REST `limit=01` or `limit=1e1`,
  or MCP limit `101`, `1.5` or `"10"`
- **THEN** the corresponding transport reports a validation issue at
  `/limit` before the read and the error omits the submitted value

#### Scenario: The default page size applies
- **WHEN** a caller omits `limit` and more than 50 eligible items exist
- **THEN** the first page contains 50 items and provides a continuation

### Requirement: Contract JSON values follow the content portable-JSON rule

Every shared contract schema that accepts a consumer-owned JSON value or JSON
object (entry `fields`, block `data` and `settings`, field metadata defaults,
layouts, visibility rules and error `details`) SHALL accept exactly the values
that content configuration normalization accepts, and SHALL refuse every
other value. The rule SHALL accept `null`, booleans, strings, finite numbers,
dense arrays and objects with the ordinary or null prototype whose own keys
are strings, whose properties are data properties, and whose children follow
the same rule. Object properties SHALL be enumerable. An array SHALL have no
own keys other than its indices and `length`, and SHALL have no holes or
accessor elements; an array element SHALL NOT need to be enumerable. A
reference cycle SHALL be refused, and an acyclic value that reaches the same
object twice SHALL be accepted. Validation SHALL return a result, never a
host stack error, for any nesting depth that a JSON parser produces.
Contract validation and content normalization SHALL be checked against one
shared table of edge values that expects no difference.

#### Scenario: An array with a named property is refused

- **WHEN** a caller validates an entry `fields` object whose list value is an
  array that also carries a non-index property
- **THEN** contract validation refuses it, as content normalization does,
  because `JSON.stringify` would drop that property

#### Scenario: A non-enumerable array element is accepted

- **WHEN** a JSON value contains a dense array one of whose elements is a
  non-enumerable data property
- **THEN** contract validation accepts it, as content normalization does

#### Scenario: Parsed request bodies are unaffected

- **WHEN** a request body produced by `JSON.parse` carries valid JSON values
  of any shape
- **THEN** contract validation gives the same result as before this rule

#### Scenario: A deeply nested value is validated

- **WHEN** a JSON value is an array nested 100,000 levels deep around a number
- **THEN** contract validation accepts it without a stack overflow, and the
  same value with an `undefined` at its innermost level is refused

#### Scenario: The edge table agrees

- **WHEN** the shared edge table (primitives, non-finite numbers, executable
  and host values, prototypes, symbol keys, accessors, non-enumerable
  properties, cycles, shared references, sparse arrays and the two array
  cases above) runs against contract validation and content normalization
- **THEN** both give the same verdict for every value

### Requirement: Model DTOs and the build export carry SEO configuration
Content-model DTOs of pages and collections with SEO enabled SHALL carry
`seo: {description, image}`, where each value is a mapped field key or
`null`. The defaults global's DTO SHALL carry
`seoDefaults: {siteName, titleTemplate, description, image}`, with `null` for
unmapped optional values. The build export SHALL carry
`seo: {models, defaults}`:

- `models` maps the key of every SEO-enabled model to its `{description, image}`
  mapping;
- `defaults` is `{modelKey, siteName, titleTemplate, description, image}` for
  the defaults global, or `null` when no global declares `seoDefaults`.

The API SHALL always send `seo` on the first export page, and the first-page
and assembled export schemas SHALL require it.

#### Scenario: Export with SEO configuration
- **WHEN** `posts` declares `seo: { description: "excerpt" }`, `home` declares
  `seo: true` and `settings` declares `seoDefaults: { siteName: "siteName" }`
- **THEN** the export `seo` is
  `{models: {home: {description: null, image: null}, posts: {description: "excerpt", image: null}}, defaults: {modelKey: "settings", siteName: "siteName", titleTemplate: null, description: null, image: null}}`

#### Scenario: Export without the key
- **WHEN** an assembled export or first page without `seo` is parsed
- **THEN** both the strict and the tolerant variants reject it

### Requirement: The build export carries a required format version
The build export SHALL carry a required `formatVersion`, a positive integer
that identifies the export's structure. The format version SHALL be `2` for
the structure defined by this contract. Adding an optional key or a key that
older consumers may ignore SHALL NOT change it. Removing a key, changing a
key's type, or changing the meaning of a value consumers rely on SHALL require
a new format version. The shared contract SHALL expose the highest format
version it defines as a constant. The strict build-export variant SHALL accept
only that current format version. The tolerant variant SHALL accept the
current format version and any higher integer, so a consumer can recognize and
report a newer format, and SHALL reject a lower one.

Format 2 SHALL require `internalLinks` arrays on delivered entries/globals in
both variants. Generic public JSON fields retain their transport
representation; reference strings require link-aware consumers.

#### Scenario: The current API sends an export
- **WHEN** a build client reads the export from either runtime
- **THEN** the response carries `formatVersion: 2`, and strict validation
  succeeds

#### Scenario: An export lacks the format version
- **WHEN** an export payload has no `formatVersion`, or carries `0` or `1.5`
- **THEN** both the strict and the tolerant build-export variants reject it

#### Scenario: An export declares a newer format
- **WHEN** an otherwise valid export payload carries `formatVersion: 3` while
  the contract's current format version is 2
- **THEN** the strict variant rejects it and the tolerant variant accepts it
  with `formatVersion: 3`

#### Scenario: A format 1 export is rejected
- **WHEN** a payload carries `formatVersion: 1`, with or without
  `internalLinks` manifests
- **THEN** both the strict and the tolerant build-export variants reject it

### Requirement: OpenAPI describes account and administration reads
The generated versioned OpenAPI document SHALL describe the user list,
invitation list, site-build history, account capabilities, settings status,
build-token list and build-token revocation operations, including their path
and query parameters, success schemas and applicable sanitized failures.
It SHALL describe the paged success contracts and `422` outcomes for the
three lists and the `ETag` response header for successful admin entry
detail reads. It SHALL describe `If-Match` on the existing draft revision
operations, including the agreement rule when a body revision is supplied.
Node and Cloudflare SHALL enforce the same described behavior and retain
the existing session or import credential policy on each route.

#### Scenario: Account and administration operations are discoverable
- **WHEN** a consumer inspects the generated versioned OpenAPI document
- **THEN** it describes `GET /api/v1/admin/users`, `GET /api/v1/admin/invitations`,
  `GET /api/v1/admin/site-builds`, `GET /api/v1/account/capabilities`,
  `GET /api/v1/admin/settings/status`, `GET /api/v1/admin/api-tokens`, and
  `DELETE /api/v1/admin/api-tokens/{tokenId}` with their response contracts

#### Scenario: Entry request headers round-trip through the documented contract
- **WHEN** a client inspects the entry detail read and the five draft
  revision operations
- **THEN** OpenAPI describes the returned tag, the optional `If-Match`
  parameter on each operation, and how it corresponds to the body revision

#### Scenario: Existing authorization is preserved
- **WHEN** an anonymous or insufficiently authorized caller invokes an
  operation documented by this requirement
- **THEN** the existing credentials and permission checks continue to deny
  the request with the existing sanitized failure response

### Requirement: Route-less collections have explicit admin and public contracts
The admin content-model DTO SHALL accept `kind: "collection"` without `route`,
and contract validation SHALL reject a route-less collection DTO carrying
`path` or `seo`. Admin entry DTOs of a route-less collection SHALL carry
`model: {kind: "collection", key}` and no slug. `GET
/api/v1/public/records/:modelKey` SHALL be an anonymous public read with the
optional `after` and `limit` parameters of the public collection read,
returning `{items, media, nextCursor?}`. Each item SHALL be a public record,
exactly `{id, modelKey, title, fields, blocks, publishedAt}` from the entry's
current published snapshot, with the block shape and ordering of public
entries and no path, slug, SEO, draft or editorial key. Items SHALL be ordered
by publication time descending, then entry ID descending, and `media` SHALL be
the public media dictionary of the page's records. The route SHALL return
`404 NOT_FOUND` when the key is malformed, names no configured model, or names
a page, a global or a collection that declares a route. The public collection
list and collection-slug reads SHALL return `404 NOT_FOUND` for a route-less
collection, and no path read SHALL return a route-less entry. A build-export
record SHALL be a public record with its `internalLinks` manifest. Adding
`records` SHALL keep the build export at `formatVersion: 2`. The route SHALL
document its 200 response schema in the generated OpenAPI document, and both
runtimes SHALL return the same shape.

#### Scenario: Published records are read
- **WHEN** an anonymous client reads `/api/v1/public/records/testimonials`
  after two testimonials were published, the second one later
- **THEN** the response lists the second testimonial first, each with title,
  fields, ordered blocks and publication time, no path or slug, and the
  resolved media

#### Scenario: Records of a routed model
- **WHEN** a client reads `/api/v1/public/records/posts` where `posts` declares
  a route, or `/api/v1/public/collections/testimonials`
- **THEN** both responses are `404 NOT_FOUND`

#### Scenario: A route-less model DTO
- **WHEN** an authenticated client lists content models including
  `testimonials`
- **THEN** its DTO has `kind: "collection"`, its list metadata, and no `path`,
  `route` or `seo`

### Requirement: Reference target discovery and resolution are route-independent

`GET /api/v1/admin/reference-targets` SHALL require one `modelKey` per
lookup, accept optional literal title-prefix `search` (up to 100 characters),
`after` and `limit` (1–50, default 20), and return draft-only and published
active entries of that page or collection model. Search SHALL use the URL picker's
trimmed, ASCII-case-insensitive prefix semantics and indexed stable
continuation. A cursor SHALL be bound to its model and search. The picker
can switch among the field's configured models. Returned items SHALL carry
entry ID, model key and kind, authorized display title and publication state,
with an optional published path. Publication state SHALL follow the current
published snapshot independently of routing. Write admission SHALL always
check the declaring field's own model constraint.

`POST /api/v1/admin/reference-targets/resolve` SHALL accept a strict
`{ids}` body with at most 200 distinct valid IDs and return keyed
`published`, `unpublished`, `missing` or `ineligible` results in a bounded
batch. For retained IDs the result SHALL be `missing`, with an additional `inTrash: true` marker only for callers with `content:write`. Missing items SHALL have no synthetic title. Global entries SHALL be
ineligible. Both operations SHALL require a browser session, `content:read` and validated
inputs before catalog reads. Invalid shapes, unsupported filters and
foreign search cursors SHALL be rejected. Existing URL target endpoints
SHALL retain their separate semantics.

#### Scenario: A published review has no public path
- **WHEN** a viewer searches the route-less reviews model and resolves a batch of previously selected IDs
- **THEN** published reviews are returned as published without paths, unpublished reviews as unpublished and absent IDs as missing; the legacy URL catalog still excludes reviews

#### Scenario: Catalog selection does not authorize a write
- **WHEN** a writer submits an existing post ID to a reviews-only field after discovering the post in another model
- **THEN** the write fails at the submitted location and no snapshot changes

### Requirement: Reference impact exposes bounded direct sources and locations

`GET /api/v1/admin/entries/:entryId/reference-impact` SHALL require
a browser session with `content:read` and an `action` of `delete` or `unpublish`. It SHALL page
direct source groups using optional `after` and `limit` (1–50, default 20).
Each group SHALL distinguish the source entry, title, model, phase/snapshot
and at most ten initial locations. Locations SHALL distinguish `sourceKey`,
`area`, relative RFC 6901 pointer and delivery status. To continue one
group, location-page mode SHALL instead accept `sourceEntryId`, `snapshotId`
and `locationsAfter` with the same `action` and `limit`. Modes SHALL be
exclusive. Results SHALL distinguish any delivered published blocker and any
draft use across the whole result even if it is outside the current page.
A deletion warning receipt SHALL bind the reference-review purpose, target,
action, actor, guarded target revision/publication and reviewed graph state.
Cursors SHALL be bound to their modes, target, action, snapshot scope where
applicable and dependency revision. Cursors and receipts SHALL be bounded to
4096 characters. Changed impact during paging SHALL return 409
`CONTENT_REFERENCE_IMPACT_CHANGED` and require a fresh view. Responses
SHALL NOT traverse upstream sources or include unrelated source data.

#### Scenario: Many incoming references span both levels of pagination
- **WHEN** a target has more than fifty current source groups and one contains more than ten locations
- **THEN** an authorized reader can visit every direct group and location in bounded pages, and the current-page summary cannot hide a blocker on a later page

#### Scenario: Automation credentials do not open browser management reads
- **WHEN** a client presents only a build, import or delegated MCP credential to a reference picker, batch resolve or impact route
- **THEN** the configured authentication policy denies the request before returning any titles, locations or receipts

#### Scenario: A location changes between pages
- **WHEN** a cursor for the review's second location page is replayed after its source is edited and the reviewed dependency graph changes
- **THEN** the server returns a conflict instead of mixing locations from different graph revisions

### Requirement: Reference admission reports stable actionable failures

A proven cycle SHALL yield HTTP 422 `VALIDATION_FAILED` with issue code
`reference_cycle` and the candidate field/block location. When bounded proof
cannot be completed the issue SHALL instead be `reference_graph_limit`.
Absent, disallowed-model and unpublished required targets SHALL yield
location-addressed issues `reference_target_missing`, `reference_target_model`
and `reference_target_unpublished`, respectively. “Required” here means the
selected occurrence must be available for the requested operation, regardless
of whether the descriptor itself is optional. Cycle details SHALL identify a
bounded witness and, when verified, the prerequisite entry to publish, using
authorized entry IDs suitable for ordinary editor links. Details SHALL
exclude raw values, unrelated content, SQL and internal exception strings.
Existing source-revision conflicts SHALL keep their code. If graph evidence
changes before commit and fresh proof is unavailable, the command SHALL return
409 `CONFLICT` with retry guidance and commit no mutation. The generated
OpenAPI contract SHALL document the request, response, authorization, closed
issue details, stated bounds and recovery semantics.

#### Scenario: An authorized publisher attempts a staged reversal out of order
- **WHEN** saving B → A succeeds but publishing it would close the old published edge A → B, which A's saved draft has removed
- **THEN** the failure identifies the initiating field, the cycle and A as the entry to publish first; it returns no source JSON dump and retains both drafts

#### Scenario: Authorization precedes graph details
- **WHEN** a viewer attempts a publication that would expose a cycle
- **THEN** the endpoint returns its ordinary authorization failure without entry IDs, cycle witnesses or graph details

### Requirement: Session-only entry trash resources

Under `/api/v1/admin`, all trash resources SHALL require a browser session, existing origin and permission checks, no-store responses, strict input and result validation and generated OpenAPI coverage. Missing authentication SHALL return 401, denied access 403, absent resources 404, stale state 409 and malformed input 422 under existing error conventions. The following actions SHALL implement entry-trash.

| Method and relative path | Contract |
| --- | --- |
| DELETE `/entries/:entryId` | Existing revision and impact inputs. Return 204 on move with `Trash-Revision` containing the committed positive revision. A second delete finds no active entry. |
| GET `/trash` | Optional `q` literal title search, `modelKey`, bounded `limit` and opaque query-bound `cursor`. Return 200 with items, optional next cursor, unfiltered total, cleanup status and server time. |
| POST `/trash/:entryId/restore` | Require positive `expectedRevision`. Return 200 with the restored draft and location-specific warnings. |
| DELETE `/trash/:entryId` | Require positive `expectedRevision` and `confirmation` equal to the exact saved title. Return 204 after purge. |

List items SHALL include entry ID, current collection key and label, title, revision, deleting actor summary, deletion timestamp and nullable expiry. Timestamps SHALL use the existing ISO transport convention. Order by descending deletion time and descending ID. Search SHALL follow collection literal matching semantics. Reject mismatched cursors. The saved-selection resolver SHALL expose retained status only to writers without returning draft content. Preserve existing singleton, impact, public and delegated contracts.

#### Scenario: Missing and stale requests
- **WHEN** an editor repeats an ordinary DELETE after success, tries restore against a different retained revision or calls the permanent endpoint
- **THEN** the respective responses are 404, 409 and 403 with no additional mutations

#### Scenario: Incorrect irreversible confirmation
- **WHEN** an administrator submits a different title for the current retained revision
- **THEN** the API rejects the confirmation with 422 and preserves the entry

#### Scenario: Wrong filter
- **WHEN** a cursor from a Posts title search is supplied for Authors
- **THEN** the request fails validation before returning a mixed page

### Requirement: Review and confirm trash operations

The same session boundary SHALL expose the following relative endpoints for entry-trash-groups. All review, submission and status requests SHALL check operation-specific permissions. Review IDs SHALL be actor-bound and expire after 15 minutes. A review SHALL never itself authorize execution.

- POST `/trash/reviews` accepts action `move`, `restore`, `purge` or `empty`. Explicit actions require unique `{entryId, expectedRevision}` pairs and move also requires a collection key. Empty accepts no filters or IDs. Return 200 with review ID, expiry, action, counts, reviewed rows for explicit actions, publication consequences and required impact reviews. Use the existing paginated impact resources for details.
- POST `/trash/groups` requires `Idempotency-Key`, review ID, explicit confirmation and applicable impact acknowledgments. Purge and empty require the literal `DELETE` as the typed confirmation. Return 202 with group ID on durable admission or identical replay. Reject mismatches and invalid challenges with 422, expired or changed reviews and conflicting key reuse with 409.
- GET `/trash/groups` with `Idempotency-Key` returns 200 with the submitter’s admitted group ID under that live key, or 404 when no such result exists. No key or typed confirmation SHALL appear in query strings.
- GET `/trash/groups/:groupId` accepts a bounded limit and continuation. Return 200 with action, progress, counts, ordered row outcomes, stable failure reasons, available continuation, closure state and covering build receipt if applicable. Return 404 for another submitter's group or expired results.

#### Scenario: No implicit empty
- **WHEN** a purge request omits selection or an empty review supplies the active list filter
- **THEN** review fails with 422 and creates no operation

#### Scenario: Lost admission response
- **WHEN** the submitting user repeats the identical confirmed request with its original live key after the review expired
- **THEN** the API returns the original group ID and a changed request under the same key returns 409

#### Scenario: An editor bypasses the admin
- **WHEN** an editor posts directly to review a permanent purge or submits an administrator's empty review
- **THEN** the API denies access without creating work or revealing reviewed rows

### Requirement: The entry schedule has a strict private representation

GET, PUT and DELETE at `/api/v1/admin/entries/{entryId}/publication-schedule` SHALL return 200 on success with a validated object containing `now` (server UTC), `intakeEnabled` (boolean), `version` (opaque nonblank string or null) and `schedule`. Only an active entry with no record SHALL return null for both version and schedule. A schedule SHALL contain `scheduleId`, `scheduler` with only `id` and `displayName`, `requestedAt`, `state` and exactly the additional fields for its state below. Dates SHALL use the shared canonical UTC millisecond format. Revisions and target public versions SHALL be positive safe integers.

| State | Additional fields |
| --- | --- |
| `pending` | None |
| `published` | `completedAt`, `revision`, `targetVersion` |
| `current` | `completedAt`, `revision` |
| `cancelled` | `completedAt`, `reason` in `manual`, `published`, `unpublished`, `trashed` |
| `failed` | `completedAt`, `reason` in `authority_lost`, `invalid_draft`, `route_conflict`, `dependency_unavailable`, `attempts_exhausted` |

All schedule DTOs SHALL reject unknown fields, including command identity, digests, lease, retry and notification metadata. Schedule versions SHALL remain independent of draft revision tags.

#### Scenario: An entry becomes current without a build
- **WHEN** a pending appointment settles as already current
- **THEN** GET returns a new version, the same schedule ID, state `current`, actual completion time and revision, with no build target

#### Scenario: A representation is inconsistent
- **WHEN** a response contains a null version with a schedule, a pending revision, a published receipt without a target, a raw request key or an unknown reason
- **THEN** strict validation rejects the response

### Requirement: Management binds schedule and draft preconditions separately

Both mutations SHALL require an `Idempotency-Key` header of 1–255 visible ASCII characters and a strict JSON body. PUT SHALL require `expectedVersion` (explicit null for absence or the observed nonblank version for replacement), `requestedAt` (canonical UTC), and `acknowledgeLatest` (boolean). Admission requires true consent to publish the latest saved draft, including subsequent saves. PUT SHALL require a positive safe draft revision via `expectedRevision`, a single strong numeric `If-Match` or both agreeing. DELETE SHALL accept only a nonblank `expectedVersion` in its body and SHALL require the observed pending version. A draft tag cannot substitute for either schedule precondition.

Failures SHALL use the shared sanitized envelope. Missing or inactive targets return 404 `NOT_FOUND`, stale observations or conflicting reuse return 409 `CONFLICT`, invalid input or rejected candidate validation returns 422 `VALIDATION_FAILED` with value-free pointer issues, and unavailable intake returns 503 `PUBLICATION_SCHEDULE_UNAVAILABLE`. Authentication and authorization retain the existing 401 and 403 contracts.

#### Scenario: Strong revision agreement
- **WHEN** PUT supplies revision 7 in the body, through `If-Match: "7"` or both
- **THEN** all three forms express the same command for the same remaining inputs

#### Scenario: A command lacks a valid precondition
- **WHEN** a publisher omits the key or schedule observation, sends a null cancellation version, omits both PUT revision sources, sends a weak or conflicting tag, or supplies an offset timestamp
- **THEN** validation returns 422 before dispatch without replacing existing work

#### Scenario: A publisher cancels during a pause
- **WHEN** a different publisher submits the pending version and a new cancellation key while intake is disabled
- **THEN** DELETE returns 200 with disabled intake, a new version, the original scheduler and the completed `cancelled` result with reason `manual`

### Requirement: Schedule list queries and pages are closed and bounded

GET `/api/v1/admin/publication-schedules` SHALL accept only `view` (`pending` by default or `results`), optional canonical decimal `limit` (1–100, default 50) and optional opaque `after` (1–4096 characters). A 200 page SHALL contain `now`, `intakeEnabled`, `items` and `nextCursor` only when further rows exist. Each item SHALL contain `entryId`, `title`, `modelKey`, `modelLabel`, non-null `version` and the non-null `schedule` representation for that view. Continuations SHALL be reusable with a different supported limit in the same view. Malformed, unsupported, foreign, mismatched and stale continuations SHALL return the same value-free 422 issue at `/after`.

#### Scenario: A reader follows a page
- **WHEN** a reader supplies only a pending page's next cursor as `after` with limit 1
- **THEN** the next pending item follows the preceding boundary and a final page omits `nextCursor`

#### Scenario: A query is invalid
- **WHEN** the reader sends an unknown view, limit 0, 101 or 01, a repeated parameter, an unknown parameter or a pending cursor for results
- **THEN** the API returns 422 with a sanitized issue for the offending parameter and no items
