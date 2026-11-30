## ADDED Requirements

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
