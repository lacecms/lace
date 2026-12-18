## ADDED Requirements

### Requirement: Effective lifecycle changes cancel pending publication atomically

A successful non-scheduled publication including manual, grouped, import and MCP publication, an unpublication or a move to Trash SHALL cancel the entry's pending appointment in the same mutation, including a leased appointment. The cancellation SHALL record the completion time and reason `published`, `unpublished` or `trashed` respectively, preserving the scheduling actor and management identity. It SHALL NOT create work of its own or change an existing terminal result. Existing permissions, guards and standalone or group build obligations SHALL remain in force. Failed operations, replays and skipped rows SHALL leave pending appointments intact.

#### Scenario: An immediate publication wins
- **WHEN** a publisher, authorized import or authorized MCP command publishes before the claim holder commits
- **THEN** the immediate publication cancels the appointment, the holder cannot publish again and only the immediate build obligation remains

#### Scenario: A reviewed group has mixed results
- **WHEN** one selected row publishes, one is already current and another fails its revision check
- **THEN** only the newly published row cancels its appointment and group closure still covers that publication once
- **AND** subsequent saves of the published row remain drafts

#### Scenario: An unpublication is replayed
- **WHEN** unpublication cancels an appointment and the original command is replayed after a fresh appointment is made
- **THEN** the replay preserves the fresh appointment and adds no version increment or build

#### Scenario: An editor moves a scheduled draft
- **WHEN** a writer with move permission moves an unpublished collection draft to Trash directly or through a confirmed group
- **THEN** the successful move cancels pending publication without a public version change or build and failed members retain their appointments

### Requirement: Draft operations preserve scheduling intent without copying it

Authorized saves including import and MCP saves and a revert SHALL preserve the pending appointment and scheduler. Duplicate SHALL leave the source appointment alone and create an unscheduled entry. Restore SHALL NOT revive cancelled work or publish the restored draft.

#### Scenario: A writer reverts and then edits
- **WHEN** a writer reverts a scheduled draft and saves further changes before execution
- **THEN** the same appointment remains pending for the newest saved revision

#### Scenario: A scheduled entry is duplicated, trashed and restored
- **WHEN** a scheduled published collection entry is duplicated, moved to Trash and restored
- **THEN** the duplicate has no schedule and the restored original retains only its cancelled result
- **AND** neither becomes public at the former deadline
