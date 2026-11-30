## ADDED Requirements

### Requirement: Exact 1.2.1 acceptance proves both populated 1.2.0 upgrades and restores

A 1.2.1 receipt SHALL bind both Node/SQLite/SILO and Worker/local D1/R2 upgrade and isolated restore results to the complete clean-source inventory, verified published origin and selected platform. A fully migrated 1.2.0 ledger including 0007 SHALL retain its identities, hashes and order, with zero migrations applied on first and repeat runs. The receipt SHALL cover preserved populated state, original media, rebuilt output and restoration of the matching origin. Validation of historical receipts SHALL retain their release-specific rules.

#### Scenario: Owner qualifies a complete patch inventory

- **WHEN** both runtimes pass their direct upgrade and isolated recovery journeys
- **THEN** the operator receives a v2 receipt identifying the tested artifacts, origin, per-runtime results and local coverage

#### Scenario: Incomplete or mismatched upgrade proof

- **WHEN** a patch receipt omits a runtime or restore, uses another inventory or origin, or reports an added migration
- **THEN** the validator rejects the receipt even if the shared journeys passed
