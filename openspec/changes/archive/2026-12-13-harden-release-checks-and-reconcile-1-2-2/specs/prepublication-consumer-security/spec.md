## ADDED Requirements

### Requirement: Full stable acceptance runs both populated upgrades and isolated restores

Full exact-artifact acceptance for 1.2.2 and subsequent stable releases SHALL run a populated Node/SQLite/SILO journey and a Worker/local D1/R2 journey from the verified direct origin. Both SHALL validate the expected migration chain and a zero-step repeat, preserved content, original media, previous SDK reads, thumbnails, rebuilt output and isolated restoration to the matching origin. Restore SHALL recover the original schema, ledger, content and output and exclude media added after upgrade.

#### Scenario: A complete patch passes

- **WHEN** 1.2.2 is qualified from fully migrated 1.2.1 with migration 0007 present
- **THEN** both runs apply zero migrations on first and repeated execution, preserve the original ledger and schema, and return separate verified recovery outcomes

#### Scenario: Version changes without a new code branch

- **WHEN** a stable successor has valid origin metadata, matching fixtures and supported migration expectations
- **THEN** full release acceptance executes both journeys against the selected candidate before reporting success

#### Scenario: A journey cannot complete

- **WHEN** the origin disagrees with the immutable release record, the migration chain is unsupported or either upgrade, restore or cleanup fails or is skipped
- **THEN** acceptance reports the failed stage and affected runtime where applicable and writes no new successful receipt

#### Scenario: Focused and prerelease checks

- **WHEN** an operator requests a single diagnostic journey or qualifies a prerelease
- **THEN** its existing coverage stays distinct and cannot qualify a stable release
