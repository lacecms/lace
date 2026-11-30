## ADDED Requirements

### Requirement: Exact 1.2.0 acceptance proves both 1.1.0 upgrades and restores

New 1.2.0 acceptance evidence SHALL bind the exact candidate inventory to populated Node/SQLite/SILO and Worker/local D1/R2 upgrades from verified published 1.1.0 and isolated restores of the origin. Each proof SHALL identify the origin revision and artifacts, the sole applied migration 0007, a zero-step repeat, preserved application state and original media, a served rebuilt site and verified restoration of the original ledger and output. The v2 journey catalog and historical evidence contracts SHALL remain valid. The required 1.2.0 upgrade results SHALL be validated as release-specific proof alongside the applicable v2 journey IDs.

#### Scenario: Both cutovers complete

- **WHEN** each runtime adds 0007 once, retains the populated state and restores the original project successfully
- **THEN** acceptance records both runtime results, the tested local coverage and exact source and target identities

#### Scenario: A receipt omits or substitutes a cutover

- **WHEN** a 1.2.0 receipt lacks a runtime result, names a different origin, reports an unexpected ledger or lacks restore evidence
- **THEN** qualification rejects it even if its common journey list and target inventory match
