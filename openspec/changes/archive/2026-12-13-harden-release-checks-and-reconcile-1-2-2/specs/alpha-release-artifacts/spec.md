## ADDED Requirements

### Requirement: Stable acceptance cannot omit an upgrade origin

For 1.2.2 and each subsequent stable target the release evidence reader SHALL require version 2 evidence with both `stableUpgrades.node` and `stableUpgrades.cloudflareLocal`. The trusted target policy SHALL identify the published direct origin and expected migration outcome independently of the submitted receipt. A missing or inconsistent policy SHALL block qualification. Historical releases SHALL remain verifiable under their original rules.

#### Scenario: An unseen stable version is selected

- **WHEN** a new stable target lacks an applicable reviewed origin or uses a policy for another target
- **THEN** validation fails with the affected version even if all shared journeys passed

#### Scenario: A future stable target has complete evidence

- **WHEN** an independently configured successor supplies the correct inventory, all applicable journeys and both matching populated upgrade and restore proofs
- **THEN** validation succeeds without adding its version to a runner or validator allowlist

#### Scenario: An incomplete report would authorize publication

- **WHEN** either runtime lacks a restore result, reports the wrong origin revision, generator digest, image identities or migration result, or the receipt claims a legacy schema
- **THEN** the evidence is rejected before it can authorize publication or cleanup

#### Scenario: A saved historical release is verified

- **WHEN** the current target changes and an operator verifies an eligible historical receipt
- **THEN** verification retains its original schema, journey set, origin and migration rules, including the RC5 cutover and the single 0007 migration for 1.2.0

### Requirement: The 1.2.2 publication record distinguishes shipped artifacts and deployment evidence

The maintained publication record SHALL identify the 2026-12-04 release, tag `v1.2.2`, template 0.56.0, source revision, four public evidence assets and their SHA-256 digests, the generator archive digest, all sixteen npm integrities, both image indexes and platform digests, and the matching local acceptance scope. Publication SHALL preserve earlier records and require separate evidence for real deployments, restores and owner approval.

#### Scenario: Maintainer verifies the release

- **WHEN** the maintainer follows the release guide, compatibility table or roadmap
- **THEN** each identifies the same published set, whose inventory and receipt match the tagged source and whose 32 local journeys and two-platform image smoke checks remain distinct from real infrastructure checks

#### Scenario: An asset or owner result is missing

- **WHEN** an asset contradicts the tagged inventory or a real-environment check has no supporting result
- **THEN** the contradictory asset prevents recording a verified set and any unsupported check remains unverified

#### Scenario: Published version remains selected between releases

- **WHEN** the immutable publication record exists before selection of a successor
- **THEN** fresh publication-eligible preparation of that version is refused, saved evidence stays readable and no new candidate is selected implicitly
