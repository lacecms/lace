## ADDED Requirements

### Requirement: Schedule reads project active membership and attribution consistently

SQLite and D1 SHALL distinguish active unscheduled entries from inactive or missing targets in a single committed entry read. Each schedule page SHALL observe one committed state across active membership, schedule, saved draft title, model and scheduler profile. Shared fixtures SHALL verify that missing profiles retain rows, inactive entries are excluded before paging and reads leave all schedule and content state unchanged.

#### Scenario: A retained entry falls within the first page
- **WHEN** a retained entry sorts between two active results and a reader requests two rows
- **THEN** both stores return the two active entries with their saved titles and model labels and hide the retained result on direct lookup

#### Scenario: A cancellation changes attribution only for the command
- **WHEN** B cancels A's appointment and a reader reloads the entry and results
- **THEN** both stores project A as scheduler and the same cancellation version and completion time

### Requirement: Schedule pages have indexed and verifiable boundaries

Both repositories SHALL use bounded indexed keyset reads ordered by `(requestedAt, scheduleId)` ascending for pending and `(completedAt, scheduleId)` descending for results. Continuations SHALL start strictly after the last returned tuple in the selected order. A continuation SHALL be invalid if its boundary no longer identifies an active row with the same view, time and schedule ID in the page read. The page SHALL distinguish an invalid boundary from a valid empty tail. Shared fixtures SHALL cover tie ordering and changes between reads without assuming a snapshot across requests.

#### Scenario: Times tie across pages
- **WHEN** IDs A, B and C share the view's time and a client fetches one row followed by two
- **THEN** pending yields A then B and C, results yield C then B and A, and neither traversal returns a duplicate or a final continuation

#### Scenario: A boundary leaves the view
- **WHEN** a pending boundary completes, a result is replaced at the same time with a new identity, or a boundary entry moves to Trash before continuation
- **THEN** both stores reject the stale continuation without silently restarting or returning a partial page

#### Scenario: Only later rows disappear
- **WHEN** the boundary is still valid but every row after it leaves the view
- **THEN** the continuation yields an empty page without another cursor
