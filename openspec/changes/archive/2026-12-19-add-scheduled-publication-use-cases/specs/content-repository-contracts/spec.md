## ADDED Requirements

### Requirement: Competing schedule transitions have identical durable effects on both stores

Shared fixtures SHALL exercise management, claims, settlement and lifecycle effects on migrated Node SQLite and local D1 using a controlled clock, independent writers and fresh reads. They SHALL verify same-unit guards for appointment, lease, active membership, authority, draft and relevant configuration, including concurrent changes after validation. A guard miss SHALL preserve the winner and produce no spurious build signal. Metadata transitions alone SHALL preserve draft, public output, exports, previews, routes, public version and outbox.

#### Scenario: Configuration changes after preparation
- **WHEN** a writer synchronizes a different model structure or projection before the prepared scheduled publication commits
- **THEN** neither store admits stale projected data and a remaining attempt validates against current configuration

#### Scenario: A competing command wins during a claim
- **WHEN** cancellation, replacement or a new lease generation wins before the old holder submits success, failure or retry
- **THEN** each stale operation leaves the winning record, content and work unchanged on a fresh read

### Requirement: Schedule outcomes survive rollback and ambiguous delivery

Both stores SHALL roll back all dependent writes on a late statement failure. Fixtures SHALL verify actual durable state after rollback, retry and loss of acknowledgement, including build coalescing and receipt stability. Only newly committed build work SHALL signal post-commit dispatch.

#### Scenario: The receipt statement fails
- **WHEN** recording the scheduled success fails after writing the snapshot, projections, preview invalidation, version and build work
- **THEN** the previous snapshot, references, route, previews, public version and outbox are intact, the claim has no success receipt and no dispatch is reported
- **AND** a later eligible attempt can complete exactly once

#### Scenario: A successful commit is reported as uncertain
- **WHEN** the processor loses acknowledgement after a routed or route-less publication commits and delivery repeats
- **THEN** a fresh reader finds the original revision, completion time and target version, one public version increment and one logical build request even when coalesced
- **AND** no retry, additional dispatch signal or second publication occurs

#### Scenario: A move fails after cancellation
- **WHEN** the last write of a standalone or grouped Trash move fails after cancelling pending work for a draft-only or published entry
- **THEN** membership, revision, appointment, previews, public state, build work and any member result roll back together
