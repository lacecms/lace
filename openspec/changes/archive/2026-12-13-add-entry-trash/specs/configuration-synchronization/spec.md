## ADDED Requirements

### Requirement: Retained drafts participate in synchronization

Planning and application SHALL include retained drafts in stored-entry counts, schema checks, model and field renames, defaults, hinted removals, block migrations, projection maintenance and concurrency checks under the same rules as active drafts. Sync SHALL preserve deletion identity, actor, time and deadline, keep the entry in Trash and refuse model removal while any entry remains. Diagnostics SHALL identify the affected model and retained count. Operators SHALL be able to purge using persisted model identity before retrying removal.

#### Scenario: Rename and evolve
- **WHEN** a retained post's collection and cover field are renamed and its block migration succeeds
- **THEN** it stays in Trash under the renamed collection with its original deadline, migrated draft and updated media usage and restores with those values

#### Scenario: Empty active list is insufficient
- **WHEN** the only remaining record is retained and a sync removes its model
- **THEN** removal is blocked until the last retained record is purged and a fresh plan confirms no entries remain
