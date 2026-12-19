## ADDED Requirements

### Requirement: The VPS dispatcher owns scheduled execution

Repository and generated production Compose deployments SHALL supply matching schedule controls to API and dispatcher. Only the dispatcher SHALL poll for appointments in production, including installations without a builder. The managed backup window SHALL cover this work under the existing dispatcher drain and shutdown rules.

#### Scenario: The API restarts
- **WHEN** the API stops with an enabled dispatcher and a pending appointment becomes due
- **THEN** the dispatcher can publish without a client and the restarted API reports the committed result without starting another poller

#### Scenario: Backup begins during publication
- **WHEN** the runner stops the dispatcher while an appointment is being processed
- **THEN** capture waits for confirmed graceful settlement and shutdown, and forced termination or an uncertain write prevents capture
- **AND** normal resumption preserves both committed outcomes and pending work
