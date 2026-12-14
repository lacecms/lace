## MODIFIED Requirements

### Requirement: Authorized content-entry lifecycle use cases
The system SHALL expose transport-neutral use cases for creating, listing,
loading, fully saving, publishing, unpublishing, reverting the draft of,
duplicating, moving to Trash, listing Trash, restoring and purging content entries through the portable application
ports. Every state-changing use case SHALL authorize the actor before state is
read or changed: creation, save, revert, and duplication require
`content:write`; publication and unpublication require `content:publish`; and
moving to Trash requires `content:write` plus `content:publish` for current publications.
Trash list, review and restore require `content:write`. Manual purge and its review require
`content:purge`. All user-initiated trash operations require a browser session, including groups.
Any writer may restore any retained draft regardless of creator, prior publication or deleting actor. Listing and loading an entry or its
snapshots SHALL require `content:read`. Authorization failure SHALL use the
stable domain authorization error and SHALL not invoke a state-changing port.
Deleting or duplicating a page or global entry SHALL fail with
`CONTENT_PAGE_SINGLETON` after authorization and before any state-changing port
is invoked.

#### Scenario: Editor can manage an unpublished draft but cannot publish it
- **WHEN** an editor creates or saves an unpublished entry and then requests
  publication
- **THEN** creation and save succeed through the respective content commands,
  while publication fails with the stable authorization error before publication
  state changes

#### Scenario: Viewer can inspect but cannot mutate content
- **WHEN** a viewer requests a list or entry load, then requests draft save,
  publication, unpublication, revert, duplication, or deletion
- **THEN** the reads return portable content values, while every mutation fails
  with the stable authorization error and no content command executes

#### Scenario: Deleting public output requires publish authority
- **WHEN** an editor requests deletion of an entry that has a published snapshot
- **THEN** deletion fails with the stable authorization error and the public
  snapshot and route remain available

#### Scenario: Editor cannot unpublish
- **WHEN** an editor requests unpublication of a published entry
- **THEN** it fails with the stable authorization error and the published
  snapshot, route, and published-state version remain unchanged

#### Scenario: Editor can revert and duplicate
- **WHEN** an editor reverts a published entry's changed draft and duplicates a
  collection entry
- **THEN** both succeed without `content:publish`, and neither changes public
  content

#### Scenario: Page deletion is refused
- **WHEN** an administrator requests deletion of a page entry, published or not
- **THEN** it fails with `CONTENT_PAGE_SINGLETON` and the entry, its snapshots,
  and its route remain unchanged

#### Scenario: Global deletion is refused
- **WHEN** an administrator requests deletion of a global entry, published or
  not
- **THEN** it fails with `CONTENT_PAGE_SINGLETON` and the entry and its
  snapshots remain unchanged

#### Scenario: Access is denied at the application boundary
- **WHEN** a viewer requests Trash, an editor requests permanent deletion, or an import, build or delegated MCP credential requests any trash operation
- **THEN** protected data and state-changing ports remain inaccessible even if the underlying account is an administrator

## ADDED Requirements

### Requirement: Inactive entries are excluded from active content operations

Ordinary lists, counts, detail, cursor anchors, public and build export reads, import matching, MCP, target pickers and preview inputs SHALL exclude trashed entries before pagination and aggregation. Ordinary mutations, including duplicate, save, preview and queued publication, SHALL recheck active state at commit. A lookup or repeated DELETE of an inactive ID SHALL follow existing missing-entry behavior. No upsert SHALL overwrite a retained ID. Only authorized trash, preserved-usage, synchronization, backup and integrity paths may inspect retained rows.

#### Scenario: Hidden from normal tools
- **WHEN** the newest of three entries moves to Trash and an editor requests a two-row page
- **THEN** the page and active count reflect both remaining entries and the removed ID cannot be opened, selected or reused by import

#### Scenario: A queued publication has stale authority over the row
- **WHEN** a pending publication runs after its draft entered Trash or after it was restored
- **THEN** the member fails the active or revision guard and cannot publish that draft
