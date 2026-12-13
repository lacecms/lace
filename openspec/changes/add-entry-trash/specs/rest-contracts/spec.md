## MODIFIED Requirements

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

## ADDED Requirements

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
