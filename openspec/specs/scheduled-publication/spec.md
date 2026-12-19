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

### Requirement: Publishers manage one appointment by observed state

Management SHALL require a browser session with `content:publish` before accessing an active entry or a replay. Any such publisher MAY replace another publisher's work or cancel it. A new schedule command SHALL require enabled intake, a strictly future UTC instant by the server clock, explicit consent to publish the latest saved draft, its observed revision and either observed absence or the exact current schedule version. It SHALL validate the saved candidate under standalone publication rules, check route availability without reserving it and guard the validated revision and schedule state at admission. Success SHALL return a fresh pending identity and version under the caller's authority, replacing any previous result.

Cancellation SHALL require the observed pending version, remain available during an intake pause and return a terminal `cancelled` result with reason `manual`, the original scheduler and the cancelling command identity. Management SHALL leave content, previews, public state and build work unchanged.

#### Scenario: An active entry receives an appointment
- **WHEN** a publisher confirms a valid saved page, global, routed collection entry or route-less record with no existing appointment
- **THEN** the committed appointment starts with zero attempts and public reads and exports still show the previous publication or absence

#### Scenario: Admission is refused
- **WHEN** a new command lacks consent, requests now or earlier, or names an invalid draft, occupied route or unavailable delivered dependency
- **THEN** the command reports the validation problem and preserves any existing appointment or result

#### Scenario: Observations change during admission
- **WHEN** a save wins after validation or two different replacements race at the same observed version
- **THEN** a command with stale observations conflicts and cannot overwrite the winning state

#### Scenario: A publisher takes over
- **WHEN** B replaces A's appointment, A loses permission and B remains authorized
- **THEN** only B's new appointment can run and B's authority governs publication

#### Scenario: Intake is paused
- **WHEN** a publisher tries to schedule or replace during a pause and another publisher cancels the observed pending version
- **THEN** new intake reports unavailable and cancellation succeeds even if the appointment is leased

#### Scenario: Unauthorized management
- **WHEN** an editor, viewer or delegated actor including an MCP publisher attempts management or replay
- **THEN** the application denies access without disclosing schedule state or writing anything

#### Scenario: Inactive target
- **WHEN** an authorized publisher targets a missing or trashed entry
- **THEN** the operation reports absence without changing stored work

### Requirement: Management retries return the latest committed state

After authorization and input shape checks, the system SHALL recognize the latest management key scoped to actor and entry. Identical operation and canonical input SHALL return the current committed state before rechecking mutable admission conditions. Changed input or operation under that key SHALL conflict. A superseded command SHALL NOT replace newer state using stale observations. Processing and automatic lifecycle cancellation SHALL preserve the latest management identity. Terminal transitions SHALL change the opaque schedule version.

#### Scenario: The original acknowledgement is lost
- **WHEN** the scheduler repeats an accepted command after the requested instant, further edits and successful execution
- **THEN** the returned state is the publication receipt and no appointment, snapshot or build is created

#### Scenario: Cancellation is retried
- **WHEN** the cancelling actor repeats the same cancellation or reuses its key for different input
- **THEN** the identical retry returns the committed cancellation and changed input conflicts
- **AND** replaying the superseded creation cannot restore pending work

#### Scenario: Cancellation loses to execution
- **WHEN** the processor commits before a cancellation using the former pending version
- **THEN** cancellation conflicts and leaves the completed publication and receipt intact

### Requirement: Execution uses the latest saved draft and current authority

Each attempt SHALL load the latest saved draft and active configuration. At commit the system SHALL require the current appointment, live lease generation, active entry and matching validated draft identity and revision for both publication and candidate failure. It SHALL check the last scheduler's current enabled account and publication permission independently of session lifetime. Loss of authority SHALL prevent even an already-current success. A changed candidate SHALL discard stale validation. New publications SHALL enforce standalone validation, projection, media, delivered reference integrity, internal links and route rules. Permanent failures SHALL record only the applicable safe reason and completion time, leave public and preview state untouched and require fresh action.

#### Scenario: Different writers finish a draft after scheduling
- **WHEN** an administrator schedules revision 4 for 09:00, an editor saves 5, a draft-only integration saves 6 at 09:03 and processing resumes at 09:05 after session expiry
- **THEN** the administrator publishes revision 6, its saved draft author remains the integration's recorded author and unsaved browser edits are absent
- **AND** the receipt distinguishes 09:00 from the actual completion time

#### Scenario: Current authority disappears during processing
- **WHEN** the scheduler is deleted, disabled or demoted after claim but before commit
- **THEN** the appointment fails with `authority_lost` without publication or build work and later account recovery does not reactivate it

#### Scenario: The draft or its dependencies become invalid
- **WHEN** required data is removed, another entry takes the provisional route or a delivered dependency becomes unavailable
- **THEN** the result is respectively `invalid_draft`, `route_conflict` or `dependency_unavailable` with no fallback to an older revision
- **AND** fixing the problem alone does not retry the appointment

#### Scenario: A save overtakes either validation outcome
- **WHEN** a newer revision commits before a valid or invalid candidate is settled
- **THEN** the old revision can neither publish nor cause a permanent validation failure and the next available attempt reads the new revision

### Requirement: A due appointment has bounded exclusive attempts

Only an active pending appointment at or after both requested and processing times, with no live lease, SHALL be claimable. One claim SHALL increment attempts and generation together and grant 60 seconds of exclusive processing. A stale, expired, cancelled or superseded holder SHALL NOT publish, fail, retry or otherwise change the row. At most five claims SHALL be allowed including interrupted claims. A transient failure or revision race on claims one through four SHALL release the lease and defer processing for 1, 2, 4 and 8 minutes respectively without moving the requested instant. The processor SHALL reconcile uncertain commits against durable state before retrying. Exhausted pending work SHALL settle as `attempts_exhausted` once storage permits and no valid attempt remains.

#### Scenario: Two processors race at the deadline
- **WHEN** one processor arrives just before the requested instant and two race exactly at it
- **THEN** the early call does nothing, one due call acquires generation one and the other consumes no attempt

#### Scenario: A stopped processor resumes
- **WHEN** a lease reaches its deadline and a peer reclaims the appointment
- **THEN** the peer owns the next generation and the previous holder cannot affect its work
- **AND** cancellation or replacement during the new lease also defeats any later write by that holder

#### Scenario: Four transient failures precede a fifth interruption
- **WHEN** the first four claims fail transiently and the fifth processor stops before recording a result
- **THEN** processing resumes no earlier than each successive backoff deadline and the fifth live lease remains protected
- **AND** after expiry and storage recovery the appointment fails exactly once without a sixth claim or build

### Requirement: Scheduled publication and its receipt commit together

A newly published revision SHALL commit its independent snapshot, delivered projections, route when applicable, pointer replacement, superseded snapshot removal, ready and pending preview invalidation, one public version increment, ordinary build enqueue or coalescing and `published` result in one atomic unit. The receipt SHALL record actual revision, completion time and target public version. A matching live published revision SHALL instead complete as `current` with revision and completion time only, without any public, preview or build mutation. Neither delivery retries nor deployment failures SHALL repeat or undo a completed publication.

#### Scenario: A new revision replaces a live publication
- **WHEN** a valid saved revision 6 becomes due while revision 3 is live and the public version is 41
- **THEN** public reads and export deliver the projection of revision 6, its previews are invalidated and the receipt records revision 6 and target version 42
- **AND** an ordinary build request covers version 42 even for a route-less entry

#### Scenario: An unchanged global is due
- **WHEN** the authorized appointment's saved global revision equals its published revision
- **THEN** the result is `current` without a build target, snapshot replacement, preview invalidation, route, version increment or build

#### Scenario: Dispatch or deployment fails
- **WHEN** a newly published appointment's build fails after the commit
- **THEN** public reads return the new snapshot and the original published receipt remains stable while build recovery proceeds independently

### Requirement: Browser readers can inspect the current appointment or outcome

Entry and site-wide schedule reads SHALL require a browser session with current `content:read` before protected lookup on every request. Readers SHALL see the server clock and whether intake is enabled independently of their permission to publish. Entry reads SHALL distinguish an active entry with no schedule from a missing or inactive entry. An existing appointment or outcome SHALL identify the last scheduler and requested instant, with the original receipt preserved on later edits. Reads SHALL remain available during an intake pause and SHALL have no processing or publication effect.

#### Scenario: An editor inspects a live entry during a pause
- **WHEN** an editor reads an overdue appointment scheduled by A and replaced by B while intake is paused
- **THEN** the reader sees B, the replacement time, the current server time and disabled intake
- **AND** reading the entry neither claims the appointment nor changes the live snapshot

#### Scenario: An active global has no schedule
- **WHEN** a viewer inspects a never-scheduled global and then a retained collection entry
- **THEN** the global reports no appointment and the retained entry reports absence without revealing its result

#### Scenario: A delegated publisher tries to read
- **WHEN** a delegated actor with content read and publication authority requests one schedule or a continuation
- **THEN** the application denies the request before reading the entry, cursor boundary or schedule

### Requirement: Pending and results views reflect active entries

The pending view SHALL include all pending work, including future, overdue, leased and deferred appointments. The results view SHALL include only the latest terminal outcome per active entry. Both views SHALL cover pages, globals, routed collections and route-less records and show the current saved title, model key and label, and scheduler profile. A missing profile SHALL use the existing actor display fallback. Public content, build exports and delegated content representations SHALL remain free of schedule metadata.

#### Scenario: A draft is renamed after execution
- **WHEN** an editor changes the title after revision 6 was published on schedule
- **THEN** results show the new saved title alongside the original revision 6 and its target public version

#### Scenario: A publisher schedules a follow-up
- **WHEN** a publisher replaces the last outcome with a new appointment
- **THEN** a fresh results read omits the entry and a fresh pending read includes only its new appointment

#### Scenario: The scheduler's account was removed
- **WHEN** a reader lists a failed appointment after the scheduler's profile disappears
- **THEN** the row remains visible with fallback attribution and its safe failure reason

### Requirement: Operators control processing and intake separately

Both deployments SHALL default `LACE_SCHEDULE_PROCESSING_ENABLED` and `LACE_SCHEDULE_INTAKE_ENABLED` to false. Intake SHALL require explicit activation, enabled processing and a configured executor. A processing pause SHALL prevent new reservations and attempts, including previously queued deliveries. An intake-only pause SHALL allow pending work to run. Neither pause SHALL alter appointments by itself.

#### Scenario: Intake cannot bypass a processing pause
- **WHEN** both controls are absent or only intake has been enabled
- **THEN** reads report `intakeEnabled: false`, a fresh schedule or replacement returns 503 and no automatic attempt runs

#### Scenario: An operator activates a deployment in stages
- **WHEN** processing is enabled on a configured deployment and intake is then enabled
- **THEN** pending work can run and authorized publishers can submit new appointments

#### Scenario: Intake closes while work is due
- **WHEN** an operator pauses intake alone with two pending appointments
- **THEN** authorized reads, replay and cancellation remain available, new intake is refused and an uncancelled due appointment can complete
- **AND** ordinary publication and the existing permission checks remain in force

#### Scenario: A restored installation starts paused
- **WHEN** the operator starts restored stores with both controls paused and an old delivery arrives
- **THEN** the operator can inspect overdue work with a documented read-only query and a publisher can cancel an observed appointment through the session API before resuming
- **AND** only the remaining eligible work runs on resume, even if an old notification for the cancelled appointment arrives again

### Requirement: Runtime recovery preserves the original publication decision

Both deployments SHALL resume eligible appointments without a client. Each delivery SHALL respect the durable processing deadline, claim limit, current scheduling authority and atomic settlement rules. Delivery count SHALL NOT replace the durable attempt count. A successful publication SHALL enter ordinary build dispatch independently of deployment success.

#### Scenario: Downtime crosses the deadline
- **WHEN** a publisher schedules for 09:00 UTC, an editor saves at 09:03 during processing downtime and execution resumes at 09:05
- **THEN** the first eligible attempt considers the 09:03 save and a valid publication records that revision, the original 09:00 request and the actual completion time separately

#### Scenario: A claim is abandoned
- **WHEN** a process stops after claiming and another invocation observes the still-pending appointment
- **THEN** the live lease prevents a second claim and after expiry processing resumes from durable state
- **AND** an expired fifth attempt settles as `attempts_exhausted` without a sixth claim

#### Scenario: An account loses publication authority
- **WHEN** the last scheduler loses publication permission before a delayed execution commits
- **THEN** the appointment fails with `authority_lost` without changing the public version or requesting a build

### Requirement: Runtime diagnostics identify work without exposing draft data

Both runtimes SHALL correlate execution events by schedule ID and record overdue age from the requested instant, durable attempts and retries, terminal outcome and safe reason when applicable, and target public version for publication. Diagnostics SHALL exclude draft values, titles, credentials, command keys, raw payloads and raw exceptions.

#### Scenario: A retry succeeds
- **WHEN** an attempt defers and a later attempt publishes
- **THEN** the events share an ID and show the delay, attempt progression and committed target version independently of the build result

#### Scenario: A failure contains sensitive input
- **WHEN** validation fails permanently or a transport throws an error containing private values
- **THEN** logs use a closed reason for the failure and contain none of those values
