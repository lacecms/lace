## MODIFIED Requirements

### Requirement: Upgrade instructions start at the latest published template

The generated `.lace/upgrade-instructions.json` SHALL describe database and configuration steps from the supported published origin. Template 0.55.0 SHALL start from published 1.2.0 template 0.54.0 and cover coordinated backup and recovery, matching artifacts, explicit zero-step migration on fully migrated SQLite and D1, configuration checks and site rebuild. The managed operations guide SHALL describe the baseline and name only checked-in migrations. Cloudflare guidance SHALL preserve operator-owned Wrangler settings, including the existing publication queue and optional Images binding. The earlier template 0.54.0 instructions for adoption of 0007 and the queue SHALL remain accessible in release-specific guidance.

#### Scenario: Latest published template project reads the next template's instructions

- **WHEN** a synchronized 1.2.0 project plans the upgrade to template 0.55.0
- **THEN** the instructions identify 0007 as already applied and explain migration, configuration checks, rebuild and recovery on its runtime

#### Scenario: Existing Worker adopts bulk publication

- **WHEN** an operator follows the earlier 1.1.0 to 1.2.0 upgrade
- **THEN** the guide identifies the queue and bindings to apply manually and preserves the customized Wrangler file

#### Scenario: A Cloudflare project adopts thumbnails

- **WHEN** an operator enables thumbnails during the upgrade
- **THEN** the guide identifies the optional `IMAGES` binding in the operator-owned Wrangler file and the Worker redeployment step

#### Scenario: Generated operations guide names only checked-in migrations

- **WHEN** a project is generated in any site mode
- **THEN** its operations guide describes the baseline and current forward migrations, names only checked-in migrations and links to applicable operations
