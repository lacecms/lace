## ADDED Requirements

### Requirement: Maintained 1.2.0 release status distinguishes publication and deployment evidence

The maintained 1.2.0 release record SHALL identify its publication date, tag, source revision, inventory SHA-256 and supporting public release reports. Compatibility and roadmap readers SHALL be able to find that record. Each claim about artifact acceptance or real deployment and coordinated restore SHALL cite evidence for the corresponding version and environment. A historical preparation handoff SHALL retain the status it reported at handoff time.

#### Scenario: A maintainer determines what shipped

- **WHEN** a maintainer follows the current 1.2.0 release references
- **THEN** the references identify published tag `v1.2.0`, template 0.54.0 and the source revision of the artifact inventory
- **AND** the local acceptance receipt, npm publication report and image publication report identify the same artifact set

#### Scenario: Real-environment evidence has not been supplied

- **WHEN** publication and local acceptance are verified but a 1.2.0 owner result for a real VPS or remote Cloudflare deployment and restore is unavailable
- **THEN** the record reports publication and the documented local coverage and identifies that environment's qualification as unverified
- **AND** a prior release's owner attestation cannot satisfy that check
