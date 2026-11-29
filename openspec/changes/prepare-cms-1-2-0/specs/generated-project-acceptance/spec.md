## ADDED Requirements

### Requirement: The 1.2.0 template upgrades published 1.1.0 projects

The upgrade suite SHALL use default and Cloudflare fixtures from integrity-verified published create-lace 1.1.0 and apply the packed 0.54.0 template. It SHALL preserve operator edits, check release pins and managed hashes, exercise managed conflicts and verify a repeated plan is a no-op. Both populated runtime upgrades SHALL use the same verified origin.

#### Scenario: Published project adopts the 1.2.0 template

- **WHEN** an operator applies the plan with locally edited site source, README, config and an applicable user-owned Wrangler file
- **THEN** the files retain their bytes and the manifest records 0.54.0 with the expected managed files and image and package pins

#### Scenario: A managed file conflicts

- **WHEN** an operator has edited a managed file that changed in 0.54.0
- **THEN** the plan identifies the conflict and protects the operator's edit
