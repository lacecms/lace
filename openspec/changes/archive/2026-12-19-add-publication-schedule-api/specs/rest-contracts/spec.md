## ADDED Requirements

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
