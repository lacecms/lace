## ADDED Requirements

### Requirement: CMS 1.2.0 selects one stable artifact set

The 1.2.0 definition SHALL select sixteen public npm packages on `latest`, the API and builder images for linux/amd64 and linux/arm64, generator template 0.54.0 and GitHub tag v1.2.0. Candidate coordinates in packages, images, block requirements, generated projects and current documentation SHALL agree. Published 1.1.0 SHALL be recorded with its immutable identities. The build handoff SHALL identify the source revision, inventory and pending qualification steps.

#### Scenario: The owner builds without separate verification

- **WHEN** preparation succeeds from the clean shipping commit
- **THEN** the owner receives the complete local inventory, package and image archives and commands to verify and publish those same files
- **AND** the handoff reports independent acceptance and live publication as pending

#### Scenario: Preparation fails partway

- **WHEN** the full build cannot finish a required package or image stage
- **THEN** the release tooling reports the failure and the handoff identifies the incomplete build without claiming a complete candidate
