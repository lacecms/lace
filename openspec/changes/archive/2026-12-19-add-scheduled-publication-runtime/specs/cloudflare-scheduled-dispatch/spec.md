## ADDED Requirements

### Requirement: Minute recovery rotates schedule notifications without executing them

When processing and Queue delivery are configured, each ordinary minute trigger SHALL reserve up to four due schedule IDs in one indexed statement and attempt one send per reserved ID. Cron SHALL NOT claim or publish an appointment. Dedicated Trash and preview invocations SHALL do no schedule work. Schedule recovery failures SHALL be isolated from other dispatchers and from the remaining sends.

#### Scenario: An invocation loses a notification
- **WHEN** a send fails, the invocation stops after rotation or the Queue loses the message
- **THEN** the appointment consumes no processing attempt from rotation or loss and a later minute pass can notify it again at or after the 60-second deadline

#### Scenario: One producer call fails
- **WHEN** the first of four schedule sends fails on a minute with due groups, outbox work and maintenance
- **THEN** the remaining sends are attempted and other dispatchers retain their normal bounded progress

#### Scenario: Recovery shares a minute with publication groups
- **WHEN** five overdue groups and five eligible schedules coexist
- **THEN** the same invocation can send four group messages and four schedule messages, leaving the remaining work for later passes without changing a schedule lease

### Requirement: Schedule delivery fits complete D1 invocation budgets

Each Worker invocation SHALL use at most 50 SQL statements including failed writes, diagnostics, retry records and deferred dispatch, at most 40 statements per mutation batch and at most 100 binds per statement. Local D1 verification SHALL measure complete invocations with enabled processing and intake.

#### Scenario: Minute recovery is saturated
- **WHEN** mixed cron runs through all OAuth phases with group recovery and expiry, schedule rotation, due builds, tracking, media and cleanup work
- **THEN** each run stays within all limits and the independent Trash rollback, retry and purge run gains no schedule statement

#### Scenario: A maximum candidate is managed and delivered
- **WHEN** authenticated management and list requests, maximum publication with post-commit work, last-write rollback with retry and duplicate delivery run as separate invocations
- **THEN** every invocation meets the limits and rollback leaves no partial publication or dispatch
