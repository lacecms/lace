## ADDED Requirements

### Requirement: The 1.2.2 template upgrades published 1.2.1 projects

The packed upgrade suite SHALL exercise default and Cloudflare projects from authenticated 1.2.1 template 0.55.0 fixtures against 1.2.2 template 0.56.0. It SHALL preserve user source, configuration and operator bindings and check the isolated Compose builder configuration for projects with a site.

#### Scenario: Both generated variants upgrade

- **WHEN** an operator applies a matching clean target to each populated fixture
- **THEN** the resulting managed hashes, image and package coordinates match the target, user files are byte-stable and a second plan is empty

#### Scenario: A managed builder definition was edited

- **WHEN** a local managed Compose edit conflicts with the isolated builder upgrade
- **THEN** apply refuses the overwrite and keeps the project intact apart from allowed conflict and recovery records

### Requirement: Labelled pull requests repeat full generated acceptance on updates

The full generated consumer workflow SHALL run on manual dispatch, on addition of `run-generated-acceptance` and on each subsequent PR synchronization while that label is present. It SHALL use the triggering revision under read-only PR permissions without deployment or publishing secrets.

#### Scenario: A labelled PR receives two updates

- **WHEN** a second update arrives before the first finishes
- **THEN** the newer revision gets a run, superseding obsolete work for that PR without cancelling another PR or a manual run

#### Scenario: Opt-in is absent or unrelated

- **WHEN** a PR without the label receives a commit or an unrelated label is added
- **THEN** the event starts no full acceptance job and cannot cancel eligible work

#### Scenario: Maintainer requests manual acceptance

- **WHEN** the workflow is manually dispatched without a pull request
- **THEN** full generated acceptance runs for the selected revision without a label
