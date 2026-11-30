## MODIFIED Requirements

### Requirement: Upgrade guidance covers only the oldest supported release onward

English/latest, delivered guides and the permanent compatibility guide SHALL explain the direct upgrade from 1.2.0 to 1.2.1. The changelog SHALL link to the permanent compatibility guide, which SHALL identify public contract boundaries and link to the detailed operations procedure. Operators SHALL be able to identify coordinated backup on the installed release, matching artifacts, ownership conflicts, explicit migration and configuration checks, original-media checks, CMS-before-SDK deployment, rebuild and coordinated recovery. Guidance SHALL retain existing queue configuration, lazy thumbnail behavior and optional operator-managed Images binding. Earlier procedures SHALL remain reachable through stable links, including the corrected 1.1.0 backup guidance for the step that installs 0007. Publication and real deployment claims SHALL reference evidence for that candidate. English/latest routes SHALL remain available.

#### Scenario: Operator on the oldest supported release upgrades

- **WHEN** a fully migrated 1.2.0 operator opens the linked procedure
- **THEN** they can identify template 0.55.0, the zero-migration expectation on SQLite and D1, the matching recovery point, managed file ownership and their runtime's cutover and rebuild steps

#### Scenario: Reader looks for unsupported upgrade steps

- **WHEN** a reader starts from 1.1.0, 1.0.0 or RC5
- **THEN** they can follow the earlier published steps in order, including the 1.1.0 backup before the one-migration 1.2.0 upgrade, and then the direct patch procedure

#### Scenario: Reader opens the compatibility guide to upgrade

- **WHEN** a reader needs deployment-specific commands
- **THEN** the permanent guide provides the origin, expected ledger result and coordinated recovery boundary and links to the full English/latest operations procedure

#### Scenario: A stable installation is selected

- **WHEN** 1.2.1 has been published and an operator uses the documented default installation
- **THEN** the stable generator selects the corresponding stable packages and images
