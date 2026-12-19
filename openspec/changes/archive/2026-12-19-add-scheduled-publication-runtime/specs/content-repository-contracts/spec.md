## ADDED Requirements

### Requirement: Notification rotation is atomic and independent of processing

SQLite and D1 SHALL offer a separate single indexed statement that reserves at most four active pending appointments ordered by notification time then schedule ID. Requested, processing and notification times SHALL all be at or before the cutoff and a live lease SHALL exclude the row. The operation SHALL return only reserved identities and advance only their notification times to the cutoff plus 60 seconds. Existing discovery reads SHALL remain side-effect free.

#### Scenario: More than four appointments are due
- **WHEN** five eligible appointments share a notification deadline and concurrent reservations use the same cutoff
- **THEN** one reserves the first four identities and the other can reserve only the fifth
- **AND** the first four cannot be reserved again before the new deadline, but each remains immediately claimable

#### Scenario: Ineligible work shares the index
- **WHEN** future, deferred, actively leased, inactive or terminal rows coexist with due pending rows
- **THEN** only eligible rows rotate, including a due row whose lease expires exactly at the cutoff
- **AND** a pending fifth attempt with an expired lease remains discoverable for exhaustion

#### Scenario: Reservation precedes a competing command
- **WHEN** a publisher cancels or replaces a reserved appointment using its previously observed version
- **THEN** reservation has changed no version, command, attempt, lease, processing time or public state and the old notification cannot act on a successor
