# scheduled-publication Specification

## Purpose

Define private, durable metadata for one scheduled publication or its latest outcome per Lace entry across SQLite and D1.

## Requirements

### Requirement: Each entry has at most one schedule record

Storage SHALL support a page, global, routed collection entry or route-less record by entry identity. An active entry SHALL have either no record, one pending appointment or one terminal outcome. The record SHALL store a unique appointment identity, independent opaque version, scheduling actor and requested UTC instant. A new appointment SHALL replace the prior result. It SHALL NOT pin a draft revision, duplicate content, retain prior outcomes or store credentials.

#### Scenario: An existing entry starts unscheduled
- **WHEN** a store with drafts and published snapshots adopts the migration
- **THEN** each entry has no schedule and the migration creates no work

#### Scenario: A draft changes
- **WHEN** an authorized writer saves a later revision of a scheduled entry
- **THEN** its appointment identity, version, actor and requested time remain unchanged and no draft values are copied into the schedule

#### Scenario: A follow-up appointment replaces a result
- **WHEN** a pending record replaces a terminal record at its observed version
- **THEN** the entry has one new appointment with a fresh identity and version, no prior result, no lease and zero attempts

### Requirement: Pending work and terminal results have distinct durable shapes

A pending record SHALL keep the requested instant independent of processing and notification eligibility, non-negative attempt and lease counters, and any lease deadline. It SHALL have no completion data. The latest management identity SHALL distinguish operation, actor, key and input digest from the scheduling actor. Terminal records SHALL preserve the requested and actual times, have no active work and identify exactly one outcome. Published SHALL include the actual revision and target public version. Already current SHALL include the revision without a build target. Failed and cancelled SHALL identify a safe reason. Invalid combinations SHALL be rejected.

#### Scenario: A retry is delayed
- **WHEN** a stored pending appointment has a later retry time than its original publication time
- **THEN** a fresh reader recovers both instants, notification eligibility, lease metadata and command identity independently

#### Scenario: Result survives a later publication
- **WHEN** the current public snapshot is replaced after a completed appointment
- **THEN** the stored publication result retains the original revision, target version and actual completion time

#### Scenario: A malformed result is rejected
- **WHEN** storage receives a published result without a target version or a terminal record with a live lease
- **THEN** the invalid state is rejected without damaging the existing record
