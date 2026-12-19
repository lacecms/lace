## ADDED Requirements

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
