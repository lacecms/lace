## ADDED Requirements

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
