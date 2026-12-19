## ADDED Requirements

### Requirement: Node polls scheduled work independently and drains on shutdown

When enabled, Node development and the VPS dispatcher SHALL check SQLite on startup after prerequisite validation and at least once per minute while idle. Each poll SHALL select at most one due processing candidate and attempt at most one claim. Polls within a process SHALL NOT overlap or wait on unrelated builder calls. Shutdown SHALL stop new polls and await active schedule work before closing storage.

#### Scenario: Multiple appointments are due
- **WHEN** two appointments become eligible while a build is still running
- **THEN** an idle poller checks within one minute and takes only the first eligible appointment, leaving the other available to a peer or a later poll

#### Scenario: Polling encounters a storage failure
- **WHEN** selection fails transiently and storage recovers
- **THEN** later polls continue, other maintenance remains available and the pending work can complete without HTTP traffic

#### Scenario: A process restarts with a file-backed database
- **WHEN** either Node entry point restarts after interruption during an attempt or after commit
- **THEN** it recovers expired work from the same SQLite file and a committed publication retains exactly one receipt, public increment and logical build request

#### Scenario: Termination interrupts a busy poller
- **WHEN** shutdown begins while one attempt is running and another row is due
- **THEN** shutdown waits for that attempt to settle and starts no further claim before closing SQLite
