## ADDED Requirements

### Requirement: Portable retained rows and review identities

A forward migration SHALL preserve all existing entries as active with unchanged snapshots, routes, revisions, metadata and public state. Both databases SHALL support a deletion time, deleting actor, nullable deadline, ordered deletion identity and consistent membership version. A retained entry SHALL have a draft and no publication or singleton identity. Active entries SHALL have no retained metadata. Indexed access SHALL cover active lists, newest retained rows, sequence enumeration, due cleanup, request replay and recovery of pending groups. Group results SHALL survive entry purge and account removal until expiry.

#### Scenario: Populated upgrade
- **WHEN** a database with a page, global, draft, published entry, references and pending publication work upgrades on either runtime
- **THEN** everything remains readable with its prior identity, Trash is empty and no content or build event is created

#### Scenario: Fault during a transition
- **WHEN** a fault is injected between a guarded content transition and its group outcome
- **THEN** neither change commits on SQLite or D1 and retry can produce exactly one result
