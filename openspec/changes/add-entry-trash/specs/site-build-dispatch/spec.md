## MODIFIED Requirements

### Requirement: Use cases explicitly request site builds

The portable mutation command SHALL carry a `site.build.requested` event
request from the application whenever the operation requests a build:

- Standalone publish, unpublish and deletion of a published collection entry SHALL
  supply reason `publication`, the acting principal's ID and the operation time.
  Publication SHALL name the new snapshot, including for route-less
  entries. Unpublication and published deletion SHALL name the snapshot
  they are removing. Deletion of a draft-only entry SHALL supply no build
  request.
- A change to media alt text, caption or focal point SHALL supply a
  conditional request with reason `media_metadata`, the editing actor,
  the effective metadata update time and a null snapshot. The write SHALL
  increment the published-state version and enqueue the event only if a
  current published snapshot references the media at the time of the
  guarded write. Tag-only edits and unchanged submissions SHALL supply no
  build request.
- Configuration synchronization SHALL supply one request with reason
  `configuration_sync`, actor `system:content-sync`, the final apply time
  and a null snapshot when the reviewed final plan advances public state.
  The request SHALL take effect only in the revalidated final mutation.
  Preview, resumable migration units, no-op apply, baseline-only apply
  and other applies with no public effect SHALL enqueue no build work.
- An administrator's manual build request SHALL supply reason `manual`,
  and an explicit retry SHALL supply reason `retry` and the selected
  build ID as retry source. Both SHALL use the requester and request time
  and a null snapshot. Neither SHALL increment the published-state version.

For grouped publication and grouped moves to Trash, each successful row that changes public content SHALL increment the public version and durably record its obligation through the row result. Only group closure with at least one such obligation SHALL request its build, with reason `publication`, the submitting actor, finalization time and a null snapshot.

Each admitted operation that advances public state outside grouped publication or grouped moves to Trash SHALL increment it once
and enqueue or coalesce its supplied build event in the same atomic write.
The event and any queued result SHALL use the target selected by that write
under the existing coalescing rules.

#### Scenario: Content lifecycle commands supply a snapshot-specific build request

- **WHEN** an authorized standalone publication, unpublication or deletion of a
  published entry commits
- **THEN** the pending request records the operation's actor, time, reason
  and new or removed snapshot as specified above, with the version that
  mutation committed

#### Scenario: A publication changes media reachability before a metadata write

- **WHEN** a descriptive metadata edit is prepared and a publication or
  unpublication adds the first or removes the last current published
  reference before the guarded media write
- **THEN** the edit commits one version increment and build request only
  if a current published reference exists at the write, and otherwise
  reports no build queued

#### Scenario: A synchronization becomes stale before its final mutation

- **WHEN** a public-changing sync supplies a build request and its final
  revalidation or write guard fails
- **THEN** it commits neither a final public version increment nor a build
  insert or coalesce

#### Scenario: An explicit build request reads the current version

- **WHEN** an administrator requests a build or retries an eligible one
- **THEN** the queue receipt and event use the published-state version at
  enqueue, including zero before the first publication, without adding
  a version increment

#### Scenario: An ordinary draft change produces no build work

- **WHEN** an entry is created, duplicated, saved, reverted or deleted
  with no change to the current public projection
- **THEN** the command commits no version increment, build event or
  build coalesce

#### Scenario: One request covers the completed group
- **WHEN** the last outstanding row finishes and at least one row was published
- **THEN** group closure and a single logical publication build request at the current public version commit together using the existing coalescing rules, and repeated finalization makes no request

#### Scenario: No group member changed public content
- **WHEN** every row failed or was already current
- **THEN** closure commits without requesting or postponing a build

#### Scenario: A mixed group removes two publications
- **WHEN** two publications and three drafts move, another row fails and delivery is repeated after closure
- **THEN** the public version advances twice, closure requests one covering build at the current version and no duplicate request occurs

#### Scenario: Recovery and erasure have no public side effects
- **WHEN** writers restore, purge or empty Trash or a scheduled cleanup commits
- **THEN** the public version, pending build deadlines and build queue stay unchanged
