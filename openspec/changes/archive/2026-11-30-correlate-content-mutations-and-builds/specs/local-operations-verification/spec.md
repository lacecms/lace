## ADDED Requirements

### Requirement: Local operations verification follows publication from request to build

The operations drill SHALL correlate a real mutation request on Node/SQLite and Worker/local D1 with its committed entry, queue event and corresponding build history. The maintained operator guide SHALL explain how to perform the same lookup using the response request ID and the existing authenticated build detail.

#### Scenario: A build succeeds or fails after publication

- **WHEN** the drill publishes known entries and exercises controlled successful and failed build outcomes on each runtime
- **THEN** it finds the request record by the response request ID and verifies the entry, model and committed target version against the operation
- **AND** it resolves the exact logged event ID to build history and verifies the recorded outcome, including the closed failure reason for a failed build
- **AND** the captured records exclude submitted content and credential sentinels

#### Scenario: Work is still pending or only accepted by a provider

- **WHEN** the event has not yet been claimed or its build has only received provider acceptance
- **THEN** the guide explains the pending interval before build detail exists and the meaning of an accepted hook response
- **AND** the operator uses the matching build's recorded state to determine which outcome has been verified
