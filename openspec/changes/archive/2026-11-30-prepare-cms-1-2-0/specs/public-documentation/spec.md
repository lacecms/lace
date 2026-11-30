## MODIFIED Requirements

### Requirement: Upgrade guidance covers only the oldest supported release onward

English/latest, delivered guides and the permanent compatibility guide SHALL explain the direct 1.1.0 to 1.2.0 upgrade. The changelog SHALL link to permanent guidance. Operators SHALL be able to identify the coordinated backup available on the old release, matching package and image versions, managed template changes, explicit 0007 migration, configuration checks, original-media checks, API-before-SDK adoption, rebuild and coordinated recovery. Guidance SHALL preserve earlier releases' procedures through versioned links and identify the operator-owned Cloudflare queue configuration and optional backup bindings. Publication and real-deployment claims SHALL refer to evidence for that candidate.

#### Scenario: Operator on the oldest supported release upgrades

- **WHEN** a 1.1.0 operator opens the linked procedure
- **THEN** they can identify template 0.54.0, the single forward migration, the matching recovery point and the actions specific to their deployment

#### Scenario: Reader looks for unsupported upgrade steps

- **WHEN** an operator needs to reach the direct upgrade origin from 1.0.0
- **THEN** they can follow the published 1.1.0 procedure before continuing with the current procedure

#### Scenario: Reader opens the compatibility guide to upgrade

- **WHEN** the reader needs deployment-specific commands
- **THEN** the permanent compatibility guide explains the contract boundaries and links to the full operations procedure

#### Scenario: A stable installation is selected

- **WHEN** 1.2.0 has been published and the operator uses the documented default installation
- **THEN** the stable generator selects the corresponding stable packages and images
