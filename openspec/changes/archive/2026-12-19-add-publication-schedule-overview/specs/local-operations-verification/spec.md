## ADDED Requirements

### Requirement: Scheduled publication rollout and recovery are verified on isolated stores

Local operations evidence SHALL cover writer drain, coordinated backup and isolated restore, migration, configuration synchronization, matching API, Admin and delivery components, staged activation and rollback safeguards on SQLite with local object storage and local D1/R2. Verification SHALL distinguish configured admission from observed execution. Evidence SHALL separate local Queue and provider simulation from real infrastructure checks.

#### Scenario: An existing installation adopts scheduling
- **WHEN** a quiescent populated installation at 0008 has a verified recovery point and advances through 0009
- **THEN** the migration is recorded once, a repeat adds nothing, existing content and media survive and no appointment is created
- **AND** the synchronized installation with both flags off serves matching Admin and private reads, refuses new intake and performs no scheduled work

#### Scenario: A restored installation has overdue work
- **WHEN** a coordinated snapshot containing two pending appointments and a completed receipt is restored after both deadlines with intake and processing off
- **THEN** private reads match the saved records, delivery cannot claim work and a publisher can inspect and cancel one appointment while paused
- **AND** enabling only processing executes the retained eligible appointment once, preserves the cancellation and prior receipt, dispatches normal build work and still refuses new appointments
- **AND** enabling intake with the matching executor admits a new appointment

#### Scenario: Worker delivery is incomplete
- **WHEN** a local Worker lacks its publication Queue despite enabled flags
- **THEN** the verification observes unavailable intake and working immediate publication
- **AND** the ready case demonstrates minute discovery, delivery through the configured producer and consumer and a committed result

#### Scenario: Rollback encounters an unsettled claim
- **WHEN** processing and intake are paused but a writer or claimed operation has yet to settle
- **THEN** the verification withholds a safe recovery point until writers drain and uncertain commits are reconciled
- **AND** recovery from a verified pre-change copy compares matching database, media, configuration and compatible binaries and checks rebuilt output before resumption
