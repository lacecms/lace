## ADDED Requirements

### Requirement: Pre-upgrade recovery instructions work on the installed 1.1.0 release

The public Operations prerequisites and upgrade procedure SHALL agree on a fully migrated, synchronized 1.1.0 installation with template 0.53.0 as the direct origin for 1.2.0 with template 0.54.0. Before package changes or migration, the procedure SHALL direct each operator to a version-pinned 1.1.0 coordinated backup and isolated restore procedure for the selected deployment. The pre-upgrade step SHALL be executable without the 1.2.0 backup CLI or Admin backup action.

#### Scenario: VPS operator prepares a recovery point

- **WHEN** an operator follows the first upgrade step on a running 1.1.0 VPS
- **THEN** the linked 1.1.0 instructions explain how to stop writers and settle work, capture WAL-consistent SQLite and original S3 media at the same point, and retain matching project files, settings, release and served output
- **AND** they describe checking the restored content and original media in isolated storage before relying on that copy

#### Scenario: Cloudflare operator prepares a recovery point

- **WHEN** an operator opens the backup step for a deployed 1.1.0 Worker
- **THEN** the link identifies the 1.1.0 procedure for quiescing writers, exporting remote D1 and copying the matching original R2 objects, with dedicated restore targets
- **AND** the operator can distinguish this procedure from a local Wrangler persistence snapshot

#### Scenario: An older installation reaches the current guide

- **WHEN** a reader starts from 1.0.0 or RC5
- **THEN** the guide points them to the applicable versioned upgrade history before the direct 1.1.0 step
- **AND** the reader can identify that the subsequent 1.2.0 migration adds `0007_publication_groups.sql` once and adds zero entries on repeat on SQLite and D1
