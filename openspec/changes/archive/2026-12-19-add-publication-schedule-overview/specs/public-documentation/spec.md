## ADDED Requirements

### Requirement: Guidance connects Schedule to authoring, automation and the session API

English/latest editing, import, MCP and API guidance SHALL explain schedule visibility and authority, the latest saved draft at execution, delayed processing, cancellation and result replacement. It SHALL distinguish CMS completion from site deployment and give readers a path from Library to the editor and build evidence.

#### Scenario: A writer finds an overdue entry
- **WHEN** a writer follows the editing guide from Library to Scheduled and Results
- **THEN** they can interpret local requested and actual times, waiting, all four outcomes and revision where applicable, identify who can manage the appointment and find the covering build for a publication

#### Scenario: Automation updates scheduled content
- **WHEN** an operator prepares a draft import or MCP save
- **THEN** guidance explains that later saved changes can go live even after the requested time during a delay, unsaved edits stay private and successful immediate publication cancels pending work
- **AND** it grants no schedule operation to delegated credentials

#### Scenario: A browser client lists schedules
- **WHEN** a developer follows the API reference
- **THEN** they can identify session permissions, list views and order, page limits, same-view continuation, restart on a stale cursor and the effect of disabled intake on reads, cancellation and new requests

### Requirement: Deployment guidance preserves a reversible scheduling rollout

Operations and deployment guides SHALL describe coordinated backups, writer and claim drain, migration 0009, configuration synchronization, matching components, executor checks and phased activation for Node and Worker installations. They SHALL preserve existing versioned upgrade procedures and operator-owned Wrangler configuration and identify checks requiring real infrastructure.

#### Scenario: An operator activates delivery
- **WHEN** an operator follows the Node or Cloudflare instructions after verifying an isolated restore
- **THEN** they can check matching API, Admin and dispatcher or minute trigger, Queue producer and consumer, verify processing and ordinary build dispatch before intake and check admission separately without overwriting existing bindings

#### Scenario: An operator restores or rolls back
- **WHEN** a restored installation may contain overdue appointments
- **THEN** the guide starts with both flags off and explains how to reconcile work in Schedule and the editor, cancel unwanted appointments and check execution before reopening intake
- **AND** rollback guidance requires pausing both paths, draining claims and reconciling writes, prefers forward repair and explains restoring matching pre-change stores, binaries and configuration together and rebuilding without rewriting migration history
