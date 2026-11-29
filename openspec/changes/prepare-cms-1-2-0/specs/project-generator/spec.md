## MODIFIED Requirements

### Requirement: Upgrade instructions start at the latest published template

The generated `.lace/upgrade-instructions.json` SHALL describe the database and configuration steps from the latest published template to the current template. Template 0.54.0 SHALL start from published 1.1.0 template 0.53.0, cover coordinated backup and recovery, matching artifacts, the one forward migration on SQLite and D1, configuration checks and rebuilding the site. The managed operations guide SHALL name only checked-in migrations. The Cloudflare guide SHALL explain provisioning the publication queue, applying producer and consumer configuration to the operator-owned Wrangler file, preserving the optional Images binding, and redeploying. Older published procedures SHALL remain available as release-specific guidance.

#### Scenario: Latest published template project reads the next template's instructions

- **WHEN** a synchronized 1.1.0 project plans the upgrade to template 0.54.0
- **THEN** the instructions identify 0007, the expected one new ledger entry, and the commands for configuration checks, rebuild and recovery on its runtime

#### Scenario: Existing Worker adopts bulk publication

- **WHEN** the owner upgrades a Cloudflare project with a customized Wrangler file
- **THEN** the file is preserved and the guide identifies the queue and bindings to apply manually alongside the existing configuration

#### Scenario: A Cloudflare project adopts thumbnails

- **WHEN** an operator enables thumbnails during the upgrade
- **THEN** the guide identifies the optional `IMAGES` binding in the operator-owned Wrangler file and the Worker redeployment step

#### Scenario: Generated operations guide names only checked-in migrations

- **WHEN** a project is generated in any site mode
- **THEN** its operations guide describes the baseline and current forward migrations, names only checked-in migrations and links to applicable operations
