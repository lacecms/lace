# entry-trash Specification

## Purpose

Recover the last saved work of a deleted collection entry while controlling public removal and expiry consistently on Node and Cloudflare.

## Requirements

### Requirement: Move a collection entry without losing its saved draft

A move SHALL accept only an active routed or route-less collection entry. It SHALL atomically recheck authority, draft revision, observed publication and the existing reference and URL impact guards, record deletion actor, time and retention deadline, advance the draft revision once and invalidate ready and pending previews. It SHALL preserve the entry ID, draft ID, saved author attribution, title, slug when applicable, fields, SEO, ordered blocks, keys and draft media. It SHALL discard the published snapshot including its exclusive references, remove its route if present and advance public state once if published. Standalone and grouped builds SHALL follow site-build-dispatch. A failed transition SHALL leave all content, previews and work unchanged.

#### Scenario: An article has diverging versions
- **WHEN** an administrator moves an article with public title A and saved title B at revision 8
- **THEN** Trash contains only B at revision 9, public reads no longer deliver A, previews are invalid and the standalone commit requests a rebuild

#### Scenario: A route-less record is published
- **WHEN** a published record without a slug is moved to Trash
- **THEN** its publication leaves public lists and exports, the version advances once and its saved record remains recoverable without a slug

#### Scenario: Concurrent change or failed commit
- **WHEN** a newer revision or publication wins admission or a statement fails after route removal
- **THEN** the move makes no changes, including to the winning publication, route or build queue

### Requirement: Restore only the selected saved work

A writer SHALL be able to restore any retained entry under its original ID and current synchronized collection, with its current saved draft intact. Restore SHALL validate the retained revision, current model and draft graph, clear all trash metadata, advance revision once and return the active draft. It SHALL warn about existing unavailable selections and preserve their IDs without restoring dependencies. It SHALL NOT publish, reclaim a public route, revive a preview, change the public version or enqueue a build. A stale operation against an old deletion SHALL NOT affect a later move.

#### Scenario: A different writer recovers an article
- **WHEN** an editor restores an administrator's former publication while another entry owns its old path and its selected author remains in Trash
- **THEN** the original article returns as a draft with its slug and a warning at the author field, the author stays in Trash and the path owner stays unchanged

#### Scenario: Publish after recovery
- **WHEN** references have been repaired and a publisher tries to publish the restored draft with an occupied route
- **THEN** ordinary publication returns `CONTENT_ROUTE_CONFLICT` and the draft stays available for correction

#### Scenario: Undo from an earlier deletion
- **WHEN** the same entry has already been restored and trashed again before an earlier restore or purge arrives
- **THEN** the stale operation fails without changing the later deletion even when both deletion timestamps match

### Requirement: Expiry uses the original deadline

A move SHALL calculate a deadline once from server time plus the configured number of 24-hour days, or store no deadline while disabled. Changing the policy SHALL NOT rewrite deadlines. Disabled cleanup SHALL suspend all scheduled entry purges including already due entries. Enabling it SHALL resume only dated entries at or after their stored deadlines. Due rows SHALL remain restorable until purge commits. Background processing SHALL progress in bounded, restartable passes on both runtimes independently of open clients.

#### Scenario: Shortening retention
- **WHEN** A is moved with 30 days and B is moved ten days later with seven days
- **THEN** A retains twenty days at that point and B becomes due first

#### Scenario: Paused and resumed
- **WHEN** cleanup pauses before A expires, B enters Trash during the pause and cleanup resumes after A's deadline
- **THEN** neither is purged during the pause, A is eligible on the next pass and B remains indefinitely until manual action

#### Scenario: A new deletion starts a new period
- **WHEN** a writer restores an undated entry and moves it again under a seven-day policy
- **THEN** the new deletion receives a fresh seven-day deadline

### Requirement: Purge is irreversible and isolated

Manual purge SHALL require current purge authority and explicit confirmation. Automated purge SHALL require an enabled policy and a non-null deadline at or before the processing time. Each purge SHALL delete only the matching still-retained incarnation, its draft and owned projections, without deleting media objects, changing incoming IDs or producing public work. A failed commit SHALL preserve the retained aggregate. Repeated passes SHALL be safe.

#### Scenario: Restore races scheduled cleanup
- **WHEN** a restore commits after the sweeper selects a due row but before its purge
- **THEN** the purge skips that row and the restored draft and media survive

#### Scenario: Purge wins
- **WHEN** an administrator permanently deletes a retained entry before a concurrent restore commits
- **THEN** the restore cannot recreate it, the remaining sources keep their target IDs and no build is requested
