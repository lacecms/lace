## ADDED Requirements

### Requirement: Acceptance evidence has a versioned journey contract

A successful `acceptance:release --artifacts <prepared-directory>` SHALL write `acceptance.json` with `schemaVersion: 2`. Its `acceptance.journeys` SHALL contain each ID applicable to the selected inventory in the table below exactly once. The catalog SHALL be fixed for a receipt schema version. A journey SHALL be recorded after all checks it represents succeed.

| Coverage | Required version 2 journey IDs |
| --- | --- |
| Generator snapshots and starter | `snapshots`, `packed-starter` |
| Node guide and Compose production | `node-development-guide-browser`, `compose-release`, `compose-build-recovery`, `compose-persistence`, `shipping-secret-scan` |
| Node contracts, media and security | `node-contracts-media`, `consumer-security-probes`, `gif-proxy-cache`, `image-delivery-starter-image-variants-lightbox-links-warm-cache` |
| Pages, existing Astro and packed Worker | `cloudflare-pages-preview`, `publication-visibility`, `existing-astro`, `cloudflare-consumer`, `cloudflare-pages-tracking`, `image-delivery-local-cloudflare-gif-validators` |
| Template and field trials | `template-upgrade`, `published-template-upgrade`, `scenario-guides`, `block-order`, `weak-etag`, `builder-source-diagnostics`, `cloudflare-credentials` |
| Operations and MCP | `packed-platform-restore-rotation`, `list-settings-mcp-proxy`, `cloudflare-list-settings-mcp-proxy` |
| Packed preview protocol | `packed-preview-node`, `packed-preview-worker` |
| Generated preview activation and withdrawal | `preview-activation-node-development`, `preview-activation-vps`, `preview-activation-worker` |
| Upgrade and restore for a 1.1.0 inventory | `stable-upgrade-and-restore-node`, `stable-upgrade-and-restore-cloudflareLocal` |

Version 2 validation SHALL require a complete publication-eligible inventory and enforce its exact SHA-256, source identity, release and template versions, package records, selected consumer platform and that platform's API and builder records. Both-platform preparation smoke coverage SHALL come from the inventory. The receipt SHALL identify the harness Git commit independently from the artifact source and report the tested consumer platform and local coverage. The receipt SHALL preserve existing release-specific upgrade proof requirements, including `stableUpgrades` for 1.1.0, and public evidence restrictions.

#### Scenario: Full coverage matches the saved inventory

- **WHEN** all required journeys pass against the verified inventory and temporary resources are cleaned up
- **THEN** the runner writes one version 2 receipt with the exact journey set, candidate identity and harness revision

#### Scenario: Journey coverage is invalid

- **WHEN** a version 2 receipt omits a required ID, repeats an ID, contains an unknown ID or has a non-string ID
- **THEN** validation rejects the receipt and diagnoses the coverage discrepancy even if the inventory identity matches

#### Scenario: Finished stages cannot cover failed or skipped work

- **WHEN** a required check fails or is skipped, exact artifact identity fails verification, or cleanup fails
- **THEN** the run reports the failing stage and leaves the directory without a new success receipt

#### Scenario: Evidence refers to different artifacts

- **WHEN** the receipt is supplied for another inventory or contains different package, platform or image records
- **THEN** validation rejects it even if the version and journey list match

### Requirement: Historical acceptance remains verifiable under its original schema

The evidence reader SHALL dispatch by the receipt's `schemaVersion` and reject unsupported versions. Version 1 validation SHALL retain its original identity, public field and applicable RC5 and 1.0.0 upgrade-origin proof rules. Import and verification of an existing published release, including cleanup and cleanup recovery, SHALL preserve the historical bytes and SHALL use the rules of the recorded version.

New candidate qualification and GitHub finalization that would create or publish a release SHALL require version 2 evidence. Verification of an already published release using version 1 evidence SHALL still verify the matching source tag and remote attachment bytes under the existing rules.

#### Scenario: Published release retains its original evidence

- **WHEN** an operator imports or verifies a valid historical version 1 receipt with its original inventory
- **THEN** the operation accepts it under version 1 rules and preserves its bytes without assigning current journey coverage

#### Scenario: New release or draft has only version 1 evidence

- **WHEN** the operator attempts to qualify a candidate or finalize an unpublished release using a valid version 1 receipt
- **THEN** the gate reports that version 2 evidence is required before creating or updating a draft or publishing the release

#### Scenario: Unsupported evidence version

- **WHEN** the selected receipt declares an unsupported schema version
- **THEN** validation fails before the evidence can authorize any release operation

### Requirement: Saved release acceptance executes the recorded committed harness

Full release acceptance SHALL resolve a single committed Git revision before loading the harness and execute the acceptance code, tests, configuration, fixtures and dependency build inputs from an isolated copy of that revision. The toolchain and frozen workspace dependency resolution SHALL come from that source. An initial checkout with staged, unstaged or non-ignored untracked source changes SHALL be rejected. Ignored files and changes to the caller's checkout after the snapshot is selected SHALL be excluded from execution. The saved candidate's inventory and archives are inputs to the harness and retain their independent source identity.

The existing artifact lock SHALL cover verification, acceptance, cleanup and exclusive receipt persistence. The receipt SHALL bind the inventory digest used for the run. A changed inventory or artifact checksum observed before persistence SHALL invalidate the run.

#### Scenario: Harness revision follows the candidate build

- **WHEN** a clean reviewed harness commit is newer than a saved candidate's source revision
- **THEN** the run executes the reviewed harness commit and records both identities in their respective receipt fields

#### Scenario: Local files differ from the committed harness

- **WHEN** a tester edits a root test, Vitest configuration, fixture or other source input before starting the command
- **THEN** the command fails the clean-revision preflight without recording acceptance

#### Scenario: Caller checkout changes during acceptance

- **WHEN** the tester switches commits or changes fixtures or ignored build output after the harness snapshot has been selected
- **THEN** later stages continue to use the selected snapshot and the receipt names that revision

#### Scenario: Another operation targets the saved set

- **WHEN** another acceptance, import, publication or cleanup operation holds the selected artifact lock
- **THEN** the acceptance command refuses the collision and leaves any existing receipt intact
