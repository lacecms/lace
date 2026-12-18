## ADDED Requirements

### Requirement: Schedule storage is conditional and isolated on both databases

Shared repository fixtures SHALL verify the same behavior on Node SQLite and local D1. A pending write SHALL require an active entry and either expected absence for creation or the current schedule version for replacement. A stale writer SHALL receive a typed conflict without overwriting the winner. Schedule writes SHALL leave drafts, public snapshots, previews, routes, public version, exports and outbox work unchanged. Entry removal SHALL cascade to the schedule on physical deletion.

#### Scenario: Two writers observe the same state
- **WHEN** independent writers race to create the first appointment or replace the same version
- **THEN** exactly one succeeds and the other observes a conflict with no partial changes to the winning record

#### Scenario: An inactive entry is targeted
- **WHEN** storage receives a pending write for a missing or retained entry
- **THEN** it refuses the write and ordinary schedule lookup exposes no appointment for that entry

#### Scenario: A schedule is stored for an entry with live output
- **WHEN** a pending record is created and replaced for a published entry with an active preview
- **THEN** its draft, preview, publication, route if any, export, public version and outbox match their original values

#### Scenario: An entry is removed permanently
- **WHEN** physical deletion removes an entry with an appointment or result
- **THEN** no schedule row remains for that entry and unrelated records are preserved

### Requirement: Schedule discovery is indexed, bounded and read-only

Both repositories SHALL return bounded, deterministic candidate sets for processing and notification using the respective eligibility time and appointment identity. Discovery SHALL exclude inactive entries, terminal rows, future appointments, work before its selected eligibility time and unexpired leases. Eligible timestamps SHALL be inclusive. Discovery SHALL NOT advance attempts, claim work or mutate notification state. Shared fixtures SHALL verify indexed selection and migration repeatability.

#### Scenario: The due set exceeds the requested limit
- **WHEN** several eligible rows share the cutoff instant and other rows are ineligible
- **THEN** repeated reads with the same cutoff and limit return the same bounded identities in stable order without changing any record

#### Scenario: A lease expires
- **WHEN** an otherwise eligible appointment reaches its lease deadline
- **THEN** it becomes discoverable again without a write or an extra attempt

#### Scenario: Migration runs twice
- **WHEN** the forward migration chain runs again after schedule fixtures have been stored
- **THEN** no further steps are applied and the stored rows and indexed lookups remain intact
