## ADDED Requirements

### Requirement: CMS 1.2.1 selects one stable patch artifact set

The release definition SHALL select all fifteen public scoped packages and `create-lace` at 1.2.1 on npm `latest`, template 0.55.0, the API and builder images tagged 1.2.1 on linux/amd64 and linux/arm64, and regular GitHub release v1.2.1. Package, runtime, block, generator, image and current guide coordinates SHALL agree. Published history SHALL include 1.2.0 and preserve its immutable release record.

#### Scenario: Owner receives source preparation

- **WHEN** the 1.2.1 source changes are ready for the owner
- **THEN** the handoff supplies commands for clean-source preparation, verification, exact-artifact acceptance, registry dry runs, publication and GitHub finalization using one inventory
- **AND** build, qualification and publication status reflect only operations actually performed
