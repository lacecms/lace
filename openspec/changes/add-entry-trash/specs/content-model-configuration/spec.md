## ADDED Requirements

### Requirement: Runtime trash retention policy

`lace.config.ts` SHALL accept optional `trash.retentionDays` as a positive safe whole number of days that yields a representable deadline, or null to disable automatic entry cleanup. An omitted setting SHALL default to 30. Policy changes alone SHALL NOT alter model, public projection or schema hashes or trigger migration or rebuild. Both runtimes SHALL reject invalid values with a diagnostic identifying the setting.

#### Scenario: Configuration defaults and pause
- **WHEN** a site omits trash, supplies an empty trash object, sets seven days or explicitly sets null
- **THEN** effective retention is respectively 30, 30, 7 or disabled with identical model projections

#### Scenario: Unsafe interval
- **WHEN** a site sets zero, a negative number, a fraction, a string or an overflowing deadline
- **THEN** configuration fails before admitting deletions or running maintenance
