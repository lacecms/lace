## ADDED Requirements

### Requirement: Schedule availability follows Worker delivery configuration

The Worker SHALL require a usable `PUBLICATION_QUEUE` producer and explicitly enabled processing for schedule intake. The schedule controls SHALL be independent of bulk publication admission. Missing delivery configuration SHALL disable schedule processing without disabling immediate publication or other independent operations.

#### Scenario: Queue binding is absent
- **WHEN** both schedule controls are enabled but the producer is missing or lacks a send operation
- **THEN** authorized reads show disabled intake, fresh PUT returns 503 and cron and old deliveries leave existing appointments untouched
- **AND** authorized cancellation and immediate publication remain available

### Requirement: The shared Queue routes one strictly validated delivery

Each schedule notification SHALL contain exactly `{ "version": 1, "type": "publication-schedule", "scheduleId": "<id>" }` with a valid identifier. The consumer SHALL handle at most the first message per invocation and retry every extra message without executing it. Existing publication-group and Trash messages SHALL keep their separate protocols. Execution SHALL derive content and authority only from durable state.

#### Scenario: A mixed batch arrives
- **WHEN** the first message is a valid schedule delivery followed by group and Trash deliveries
- **THEN** only the named appointment can be processed and both extras are retried for their original handlers
- **AND** a group or Trash message delivered first still follows its own handler even while schedules are paused

#### Scenario: The envelope is invalid
- **WHEN** a message has an unknown version, invalid identity, mixed discriminators or an additional actor, draft or timing field
- **THEN** the consumer acknowledges the invalid message without performing a lookup or mutation and logs only a safe diagnostic

#### Scenario: Two deliveries race or arrive late
- **WHEN** concurrent messages target one appointment or a delayed message targets a replaced, cancelled or completed identity
- **THEN** at most one live attempt runs, stale deliveries cannot change the successor and a committed publication has one public increment and one logical build request

#### Scenario: A delivery cannot confirm progress
- **WHEN** storage fails before the consumer can establish a durable outcome
- **THEN** the consumer requests bounded transport retry and minute recovery remains possible after transport retries end
- **AND** a delivery before a durable backoff or lease deadline consumes no additional attempt

### Requirement: Backup permits cover schedule work and post-commit dispatch

On installations using managed backup, the Worker SHALL hold writer admission for the full cron or consumer invocation including deferred writes. A Queue invocation that commits inserted or coalesced outbox work SHALL run one ordinary best-effort post-commit pass. No other schedule delivery SHALL trigger a pass. Dispatch failure SHALL leave committed work recoverable through ordinary outbox recovery.

#### Scenario: The maintenance fence closes
- **WHEN** an enabled deployment denies a new cron or Queue invocation a writer permit
- **THEN** no notification is reserved or sent, no appointment changes and blocked Queue work remains recoverable

#### Scenario: Backup begins after writer admission
- **WHEN** a permitted consumer commits publication and its dispatch pass is still active
- **THEN** capture waits for positive settlement including that pass and an uncertain write keeps the backup fence closed

#### Scenario: The pass fails or there is nothing to dispatch
- **WHEN** a publication commits but dispatch fails and the delivery repeats
- **THEN** the receipt remains published and ordinary outbox recovery can dispatch the build without a second publication or a new pass from the duplicate
- **AND** a current result, rejection, deferral or rolled-back attempt registers no pass
