## ADDED Requirements

### Requirement: The 1.2.1 template upgrades published 1.2.0 projects

The upgrade suite SHALL use default and Cloudflare installations generated from the integrity-checked published 1.2.0 archive and apply the packed 0.55.0 template. Both fixtures SHALL identify the published revision and template and retain the original managed file digests.

#### Scenario: Operator accepts the managed template plan

- **WHEN** the project has operator edits to its README, site source, configuration or Cloudflare Wrangler configuration
- **THEN** applying the plan preserves those edits and records the expected managed hashes, matching 1.2.1 pins and target template
- **AND** a repeated plan reports no pending changes

#### Scenario: A changed managed file has local edits

- **WHEN** the operator plans the patch upgrade
- **THEN** the plan identifies the conflict and protects the local file
