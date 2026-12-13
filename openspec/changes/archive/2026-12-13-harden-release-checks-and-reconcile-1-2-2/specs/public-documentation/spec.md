## MODIFIED Requirements

### Requirement: Upgrade guidance covers only the oldest supported release onward

English/latest Getting Started, Operations, delivered guides and the permanent compatibility guide SHALL agree on the selected direct upgrade origin. For 1.2.2 that origin is fully migrated and synchronized 1.2.1 using template 0.55.0. The changelog SHALL link to the permanent compatibility guide, which SHALL identify public contract boundaries and link to detailed operations. Guidance SHALL cover coordinated backup and isolated restore with the installed version, matching artifacts, ownership conflicts, explicit migration and configuration checks, original media, CMS-before-SDK deployment, rebuild and coordinated recovery.

Guidance SHALL retain existing queue configuration, lazy thumbnails and the optional operator-managed Images binding. Earlier procedures SHALL remain reachable through stable links, including the corrected 1.1.0 backup guidance for the step that installs 0007. Publication and real deployment claims SHALL reference evidence for that candidate. English/latest routes SHALL remain available.

#### Scenario: Operator on the oldest supported release upgrades

- **WHEN** a fully migrated 1.2.0 operator opens the procedure
- **THEN** they can follow the zero-migration upgrade to 1.2.1 template 0.55.0 first, with the matching recovery point, ownership checks and runtime-specific cutover and rebuild steps, before proceeding to 1.2.2

#### Scenario: Reader looks for unsupported upgrade steps

- **WHEN** a reader starts from 1.1.0, 1.0.0 or RC5
- **THEN** they can follow earlier published steps in order, including the 1.1.0 backup before the one-migration 1.2.0 upgrade and both subsequent patch procedures

#### Scenario: Reader opens the compatibility guide to upgrade

- **WHEN** a reader needs deployment-specific commands
- **THEN** the permanent guide provides the origin, expected ledger result and coordinated recovery boundary and links to the full English/latest operations procedure

#### Scenario: A stable installation is selected

- **WHEN** an operator uses the documented default installation for published 1.2.2
- **THEN** the generator selects the corresponding stable packages and images

#### Scenario: An operator deploys the isolated builder

- **WHEN** an operator follows the direct patch procedure from 1.2.1
- **THEN** it identifies template 0.56.0, zero first and repeat migrations on SQLite and D1, and adoption of the matching builder and executors before resuming Compose builds

#### Scenario: One current guide skips an intermediate release

- **WHEN** a current guide claims a direct 1.2.0 to 1.2.2 upgrade
- **THEN** documentation checks identify that guide and fail even when its links resolve

## ADDED Requirements

### Requirement: Cloudflare provisioning includes the publication Queue

The internal real-account handoff, public Cloudflare guide and delivered instructions SHALL agree that each generated installation requires a publication Queue before Worker deployment. They SHALL identify provisioning permissions, queue selection, the `PUBLICATION_QUEUE` producer and matching consumer, and how to verify both. Existing deployments SHALL retain their configured queue.

#### Scenario: Fresh account setup

- **WHEN** an operator provisions a new installation following the handoff
- **THEN** they can create the configured queue before deploying, verify both bindings and safely identify disposable resources for cleanup

#### Scenario: Existing Worker is redeployed

- **WHEN** the installed queue exists under an operator-selected name
- **THEN** the guide preserves it and directs the operator to resolve absent or mismatched bindings before declaring bulk publication ready
