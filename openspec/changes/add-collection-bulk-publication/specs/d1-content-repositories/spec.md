## MODIFIED Requirements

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
