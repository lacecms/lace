## MODIFIED Requirements

### Requirement: Publication is guarded, idempotent, and build-independent
The system SHALL publish only after strict validation and shall resolve the
candidate public route before invoking one guarded atomic publication operation.
The operation SHALL use the caller's expected draft revision, a new publication
snapshot identity, and the application clock time. A conflicting route,
singleton, or stale revision SHALL fail without a partial publication. A
non-empty idempotency key scoped to the same content entry and authenticated
actor SHALL return the original successful publication result when retried and
MUST NOT create another published snapshot, increment public content version,
or enqueue another build event. Reusing that scope/key with materially different
publication input SHALL fail without changing content. For a standalone command, successful publication
SHALL atomically enqueue or coalesce durable build work and report a queued
build outcome with the target version; a replay SHALL report that no new work
was queued. Trigger acceptance, failure, or unavailability after commit SHALL
not undo, obscure, or retry the successful publication.

A grouped row SHALL use the same content guards. Its atomic mutation SHALL record the result in its group, which SHALL request any build at closure.

#### Scenario: Route conflict leaves published content untouched
- **WHEN** a publish candidate resolves to a route owned by a different entry
- **THEN** publication fails with the stable route-conflict error and neither
  entry's public snapshot, route ownership, or public content version changes

#### Scenario: Retry returns a publication once
- **WHEN** a publisher retries an already successful publication with the same
  entry, actor, idempotency key, and input
- **THEN** it receives the original publication result, the existing published
  snapshot remains current, and no additional build event is enqueued

#### Scenario: Build dispatch failure does not roll back publication
- **WHEN** guarded publication succeeds and the subsequent build trigger rejects
  or throws for the resulting public version
- **THEN** the use case has already reported publication as successful with a
  queued build outcome, and public reads return the new immutable snapshot

#### Scenario: A grouped publication commits its result
- **WHEN** a confirmed row passes publication and its current processing lease and row are admitted
- **THEN** the snapshot, public version increment, preview invalidation and successful row result commit together, and the group finalizer owns its build request
