# Project Generator

## Purpose

The project generator creates a fresh, upgrade-aware Lace project while protecting existing user files and separating user-owned source from managed infrastructure.

## Requirements

### Requirement: The generator accepts only safe project targets

The `create-lace` executable SHALL support `create <dir>` for a new project, bare `<dir>` as the `pnpm create lace <dir>` shorthand, and `init .` for the current directory. It SHALL resolve the target to an absolute path and SHALL reject a file, a symbolic-link target, an existing directory containing anything other than `.git`, `README.md`, and `LICENSE`, missing or extra positional arguments, and unsupported flags. It SHALL NOT follow an allowed entry that is a symbolic link. An existing `.git` SHALL be a directory or regular file. An existing `README.md` or `LICENSE` SHALL be a regular file.

#### Scenario: New directory
- **WHEN** a user runs `create-lace create my-site` and that path does not exist
- **THEN** a project is created at its resolved path

#### Scenario: pnpm create shorthand
- **WHEN** a user runs `pnpm create lace my-site` and that path does not exist
- **THEN** the executable creates the same project as `create-lace create my-site`

#### Scenario: Existing empty directory
- **WHEN** a user runs `create-lace init .` in an empty directory
- **THEN** the project is generated in the same directory and contains its generated README and ownership manifest

#### Scenario: Existing empty repository
- **WHEN** a user runs `create-lace init .` in a directory containing only `.git` and `README.md` and no other process modifies them
- **THEN** both original entries stay in place with their bytes unchanged and the project files are added

#### Scenario: Existing work is protected
- **WHEN** the target has any other entry, is a file or symbolic link, or a preserved entry is a symbolic link or has an unsupported type
- **THEN** the command exits unsuccessfully with a clear target error and does not change the target

### Requirement: Generated projects separate owned source and managed files

The generator SHALL produce typed root `lace.config.ts`, root pnpm workspace files, `.env.example`, Docker Compose infrastructure, and `.lace/manifest.json`, and SHALL produce user-owned `site/**` Astro source only in starter site mode. It SHALL offer an optional Cloudflare CMS Worker through `--cloudflare` in every site mode: a managed Worker entry `worker/index.ts`, a user-owned Worker configuration `worker/wrangler.jsonc`, and a managed local variables example `worker/.dev.vars.example`; in starter and existing-site modes it SHALL also add the managed static-site Pages workflow. It SHALL NOT generate a root Pages `wrangler.jsonc`. The generated project SHALL reference the Lace engine and admin as versioned dependencies or images and SHALL NOT contain editable engine or admin source. Templates and manifest SHALL contain no credentials, tokens, or usable secrets.

#### Scenario: Default project
- **WHEN** a user generates a project without optional flags in a non-interactive terminal
- **THEN** the project has editable site/configuration and managed Node/VPS workspace and deployment files, with no Cloudflare Worker files or workflow

#### Scenario: Cloudflare project
- **WHEN** a user generates a starter project with `--cloudflare`
- **THEN** `worker/index.ts`, `worker/.dev.vars.example` and the Pages workflow are classified as managed, `worker/wrangler.jsonc` is classified as user-owned without a digest, and no root `wrangler.jsonc` exists

#### Scenario: Cloudflare project without a site
- **WHEN** a user generates a project with `--no-site --cloudflare`
- **THEN** the Worker files are present, no Pages workflow and no `site/` directory exist, and the Worker configuration declares no build-site identity

#### Scenario: Project without a site
- **WHEN** a user generates a project with `--no-site`
- **THEN** no `site/` directory exists and the manifest lists no `site/` path

### Requirement: Ownership metadata is deterministic and verifiable

The manifest SHALL identify its schema and template version, record the site mode and path as `site: { mode, path }` (`starter` with `site`, `existing` with the relative site path, or `none` with `null`), and classify every generated template file as `user` or `managed`. It SHALL record the lowercase SHA-256 digest of the exact bytes of each managed file and SHALL record no digest for user-owned files. The manifest itself is metadata and SHALL NOT hash itself. For the same template version, site mode, path, and options, generated managed-file bytes and manifest contents SHALL be stable apart from project-name substitutions specified by the template.

#### Scenario: Ownership audit
- **WHEN** a project is generated and each managed file is hashed
- **THEN** every digest matches the manifest and no user-owned file has a digest

#### Scenario: Repeat generation
- **WHEN** the generator creates two projects with the same name, site mode, path, and options in different parents
- **THEN** their generated file bytes and manifests are identical

### Requirement: Generation preserves the target on failure

The generator SHALL stage the generated project files in a sibling temporary directory before publication. For an allowed existing directory, it SHALL add files in place and SHALL NOT move or replace the target directory or copy, move, overwrite, or delete any of the original allowed entries. It SHALL revalidate the target and its allowed entries immediately before adding project files and stop if the target directory was replaced or the set or type of allowed entries changed while staging. During publication it SHALL create only unoccupied generated paths, stopping on a conflict without overwriting the occupant, following a conflicting symbolic link, or merging into a directory created by another writer. These rules SHALL apply to every command form that uses an existing target and to every site mode with or without `--cloudflare`.

The generator SHALL write the ownership manifest after the other generated files have been written successfully and SHALL report success only once the generated project is complete. A failure before the first addition SHALL leave the target untouched by the generator. If a failure occurs after an addition, the generator SHALL leave the partial output and staging files available for inspection. It SHALL report the failure, the target and staging paths, and the generated paths it added or partially wrote. Recovery instructions SHALL explain how to preserve any subsequent edits, move aside only the generated output after inspecting it, and retry when the target is eligible again. A staging cleanup failure SHALL identify the remaining staging path and the cleanup action. A failed command SHALL never claim success.

#### Scenario: Concurrent README and Git edits
- **WHEN** another process updates the bytes of `README.md` and `LICENSE` and changes Git metadata under `.git` after staging begins and the target still meets the admission rules
- **THEN** generation succeeds, the latest bytes and Git state are present through the original target path, and the target directory itself is unchanged in identity

#### Scenario: Git worktree metadata
- **WHEN** `init .` runs in an allowed directory whose `.git` is a regular Git worktree file
- **THEN** generation leaves that file in place and does not modify the Git directory it points to

#### Scenario: The existing target changes during staging
- **WHEN** the existing target directory is replaced or its allowed entries change shape before final validation
- **THEN** the command exits with an error and leaves the current contents at the target untouched

#### Scenario: A destination becomes occupied during publication
- **WHEN** another process creates a file, directory, or symbolic link at a generated destination after final validation and before it is created by the generator
- **THEN** the command fails and identifies the conflict, retains the occupant as-is, and reports recovery information for any partial output

#### Scenario: Two initializers compete for one directory
- **WHEN** two generators attempt to publish complete stages into the same existing target and no unrelated failure occurs
- **THEN** one finishes and the other exits with a conflict, and the result contains the successful run's project without files from the other run

#### Scenario: Staging failure
- **WHEN** a template write fails before publication
- **THEN** the original target is unchanged and no partial generated tree appears there

#### Scenario: Publish failure for init
- **WHEN** publication fails after adding some files and before writing the ownership manifest
- **THEN** the CLI exits with code 1 without a success message, the target and all user work remain in place, the manifest is absent, and the reported paths and instructions let the user inspect the partial output and retry after recovery

### Requirement: Root README is user-owned and existing introductions are preserved

Fresh generated projects SHALL contain a root `README.md` classified as user-owned without a digest in the ownership manifest. When an allowed target already contains a regular `README.md`, generation SHALL leave the file in place and classify that path as user-owned without a digest or writing to it. Successful CLI output SHALL direct fresh consumers to README and name the generated scenario guides and `docs/lace-operations.md`. When preserving a README, output SHALL explicitly identify the preserved file, the scenario guide paths, the operations reference, and manual incorporation of Lace instructions. A project generated in a `cms/` directory SHALL place these files inside that installation root. The same rules SHALL apply with and without `--cloudflare`.

#### Scenario: Fresh root quickstart
- **WHEN** a consumer generates a fresh project in `cms/`
- **THEN** `cms/README.md` contains the Lace requirements and scenario guide links, its manifest entry has user ownership without a digest, and CLI output points to README, the scenario guides and the operations guide

#### Scenario: Existing README including arbitrary bytes
- **WHEN** `init .` succeeds in an allowed target containing a regular README
- **THEN** the README retains every existing byte including edits made by another process during generation, its manifest entry is user-owned, and CLI output directs the consumer to the scenario guides, the operations guide and manual incorporation

#### Scenario: Failure while preserving an introduction
- **WHEN** staged generation or publication fails in an allowed target with README
- **THEN** the original README and other allowed entries stay in place with all user edits intact, and the command reports any partial output without claiming successful setup

#### Scenario: Cloudflare ownership parity
- **WHEN** a project is generated with `--cloudflare` and an allowed existing README
- **THEN** the README preservation, ownership and fallback match the default variant, and output also names the Cloudflare guide

### Requirement: Generated deployment declares an explicit build site
Generated Compose and `.env.example` SHALL explicitly select the generated installation root, `site` project, root frozen lockfile, `dist` static output and safe default site identity. The bind mount SHALL remain read-only and SHALL reject missing source rather than create directories. API and builder SHALL receive identity from the same deployment inputs. Operators SHALL be able to select an existing standalone Astro root or a workspace Astro package alongside a separately generated CMS directory by changing deployment configuration, without regenerating or overwriting user source. The generator's empty-target rule SHALL remain unchanged.

#### Scenario: Default generated deployment
- **WHEN** an operator starts a compatible generated Compose stack without source overrides
- **THEN** it selects the generated `site` with the declared default identity and fixed release storage

#### Scenario: CMS is beside existing Astro source
- **WHEN** an operator configures the documented parent-root mount and explicit project selection from `cms/`
- **THEN** builder source resolves inside `/source` and API/admin receive the same safe identity without mounting host credentials

### Requirement: Project creation selects an explicit site mode
The generator SHALL accept at most one of `--starter`, `--existing-site <path>`, and `--no-site`; a second mode flag or a missing path SHALL be a usage error (exit 2) before any filesystem change. `--cloudflare` SHALL be accepted with every mode. An explicit flag SHALL always win. Without a mode flag, when both standard input and standard output are terminals, the generator SHALL ask for the mode and, for existing-site mode, the path; the default answer SHALL be existing site at `..` when the target's parent directory contains `astro.config.*` and a `package.json` declaring `astro` as a dependency or dev dependency, otherwise starter. Without a terminal and without a flag, the generator SHALL use starter mode and print the flags for the other modes. `init .` SHALL keep the empty-target rule in every mode.

#### Scenario: Non-interactive default
- **WHEN** `create-lace my-site` runs without a terminal and without a mode flag
- **THEN** starter mode is used and the output names `--existing-site <path>` and `--no-site`

#### Scenario: Interactive default with a detected Astro parent
- **WHEN** `create-lace cms` runs in a terminal inside an Astro project and the operator accepts the defaults
- **THEN** the project is generated in existing-site mode with path `..`

#### Scenario: Interactive default without an Astro parent
- **WHEN** `create-lace my-site` runs in a terminal in a directory that is not an Astro project and the operator accepts the default
- **THEN** starter mode is used

#### Scenario: Conflicting flags
- **WHEN** `create-lace cms --no-site --existing-site ..` runs
- **THEN** the generator prints usage, exits with code 2, and creates nothing

#### Scenario: Headless Cloudflare CMS
- **WHEN** `create-lace cms --no-site --cloudflare` runs, or the interactive answer is no site with `--cloudflare`
- **THEN** generation succeeds in no-site mode with the Cloudflare Worker files

### Requirement: Existing-site paths are validated and never modified
In existing-site mode the path SHALL be a relative POSIX path of segments containing only ASCII letters, digits, `.`, `_`, and `-`, with no empty segment, no `.`-only segment other than `..`, no segment starting with `-`, and no backslash, control character, or absolute prefix. It SHALL resolve outside the generated target, to an existing directory reached without symbolic links, containing `astro.config.*` and a `package.json` that declares `astro`. Otherwise generation SHALL fail before writing. The generator SHALL never write, move, or delete anything in the existing site.

#### Scenario: Path inside the target or escaping into a symlink
- **WHEN** `--existing-site site` or a path through a symbolic link is given
- **THEN** generation fails with an error naming the rule and the target is unchanged

#### Scenario: Directory is not an Astro project
- **WHEN** `--existing-site ..` points to a directory without an Astro config
- **THEN** generation fails and states that an Astro project root is required

#### Scenario: Existing site untouched
- **WHEN** a project is generated with `--existing-site ..`
- **THEN** every file in the parent site outside the generated target is byte-identical before and after generation

### Requirement: Managed files are rendered from the site mode
The generator SHALL render managed files from the site mode and path using the build-site variables of the generated deployment and SHALL NOT introduce a second site-selection mechanism. In starter mode managed files SHALL equal the starter layout. In existing-site mode `pnpm-workspace.yaml` SHALL list no packages, root `dev` and `build` scripts SHALL run `astro dev` and `astro build` in the site path and no `typecheck` script SHALL exist, `.env.example` and Compose SHALL default to source root `<path>`, site directory `.`, and output `dist`, and the Cloudflare Pages workflow SHALL install, build and deploy the site at `<path>`. In no-site mode `pnpm-workspace.yaml` SHALL list no packages, no `dev`, `build`, or `typecheck` script SHALL exist, `.env.example` SHALL contain no build-source or build-site identity settings, and Compose SHALL contain no builder service, no builder URL, secret, or dependency for the dispatcher, and no build-site identity for the API, so build requests fail with the existing trigger-unavailable reason and Admin shows an unconfigured site. README and the operations guide SHALL describe the project's own mode and path.

Managed files SHALL additionally be rendered from the Cloudflare selection. With `--cloudflare`, the root `package.json` SHALL depend directly on the release's Cloudflare platform and database packages and SHALL contain local-only `cf:*` scripts for Worker variable preparation, local migration, synchronization, bootstrap, development and an account-free bundle check; `.env.example` SHALL default the local Cloudflare operator target to the generated Worker configuration, the shared local state directory and the configuration's placeholder D1 ID; README and the operations guide SHALL describe the generated Worker. Without `--cloudflare` these dependencies, scripts and Worker sections SHALL be absent and the Cloudflare operator settings SHALL remain empty. The Cloudflare selection SHALL NOT be a second site-selection mechanism.

#### Scenario: Existing-site managed files
- **WHEN** a project is generated with `--existing-site ..`
- **THEN** its Compose builder defaults mount `..`, select `.` and `dist`, root scripts run Astro in `..`, and the workspace lists no packages

#### Scenario: No-site Compose
- **WHEN** a project is generated with `--no-site`
- **THEN** its Compose file defines no `builder` service and the dispatcher configures no builder

#### Scenario: Cloudflare-rendered managed files
- **WHEN** the same site mode is generated with and without `--cloudflare`
- **THEN** only the Cloudflare variant's root `package.json`, `.env.example`, README and operations guide contain the Worker dependencies, `cf:*` scripts, local Cloudflare defaults and Worker guidance

#### Scenario: Snapshot per mode
- **WHEN** the generator runs twice per mode and Cloudflare selection with the same options
- **THEN** each variant's tree and manifest match its committed snapshot

### Requirement: Generator output names the next steps for the mode
After generation the generator SHALL print the selected mode and path. For existing-site mode it SHALL direct the operator to run `pnpm exec lace add block --all --site <path>` after installation and to follow `docs/lace-astro-site.md`; for no-site mode it SHALL point to the same guide for a later connection; for starter mode it SHALL keep the existing next steps. With `--cloudflare` it SHALL additionally direct the operator to the Cloudflare Worker section of `docs/lace-operations.md`.

#### Scenario: Existing-site next steps
- **WHEN** generation with `--existing-site ..` succeeds
- **THEN** the output contains `pnpm exec lace add block --all --site ..` and `docs/lace-astro-site.md`

#### Scenario: Cloudflare next steps
- **WHEN** generation with `--cloudflare` succeeds
- **THEN** the output names the Cloudflare Worker section of `docs/lace-operations.md`

### Requirement: The starter project delivers a configured site
The generated `lace.config.ts` SHALL register every built-in block, SHALL declare a `home` page and a `posts` collection that allow every built-in block, SHALL enable SEO with `seo: true` on `home` and `seo: { description: "summary" }` on `posts`, SHALL declare a `settings` global labelled "Site settings" with a required text field `siteName` and optional `tagline`, `description` (textarea) and `image` (media) fields whose `seoDefaults` map `siteName`, `description` and `image`, and SHALL declare a `navigation` global labelled "Navigation" with no fields that allows only the `navigation` block. In starter mode the user-owned site SHALL contain:

- the adapter loader `src/lib/lace.ts`, the block map `src/lace/blocks.ts`, `lace.site.json` and one component per built-in block under `src/components/lace/`, byte-identical to the current registry revisions and recorded in `lace.site.json`, and no site-local loader, rendering or rich-text helper files;
- a base layout that renders the adapter's SEO head component from `site.seo(entry)`, a header from the published `settings` global with static fallbacks while it is unpublished, and the published `navigation` global's blocks with a fallback link to the home page while it is unpublished;
- a post route rendered with `og:type` `article` and `sitemap.xml` and `robots.txt` endpoints built with the adapter's helpers;
- a `package.json` that declares `sharp` at the version Astro's image service uses, and an `astro.config.mjs` that reads the project `.env` when present, overlays the process environment and passes `laceImageConfig` of that environment as the Astro `image` configuration;
- a stylesheet with the gallery grid, navigation layout, lightbox and image link focus rules, and `public/_headers` applying `Cache-Control: public, max-age=2592000, immutable` to `/_astro/*`.

Every generated file SHALL appear in the ownership inventory, and the site files SHALL be user-owned.

#### Scenario: A new starter project is generated
- **WHEN** a starter project is generated
- **THEN** its configuration registers every built-in block and declares the `settings` and `navigation` globals, its site holds one registry component per built-in block with a matching lock and block map, and its layout renders the SEO head, the settings header and the navigation global with fallbacks

#### Scenario: Starter components follow the registry
- **WHEN** a starter project's block components are compared with the current registry items
- **THEN** they are byte-identical and `lace.site.json` records the same revisions

#### Scenario: Existing-site and no-site projects
- **WHEN** a project is generated with `--existing-site <path>` or `--no-site`
- **THEN** no site file is written and the configuration declares the same models and globals as the starter

### Requirement: Generated deployment files carry proxy, caching, build and email settings
The managed web proxy SHALL serve site responses with `Cache-Control: no-cache`, SHALL allow media uploads up to the documented multipart limit while other requests keep the smaller JSON body limit, SHALL apply the 30-day immutable cache rule to `/_astro/` and SHALL refuse `/_headers`. In starter and existing-site modes the managed Compose file SHALL mount a builder cache volume on the builder and declare it; in no-site mode it SHALL declare neither. The Compose builder service and the managed Cloudflare Pages workflow SHALL pass the optional `LACE_BUILD_SITE_URL` and `LACE_SITE_INDEXING` settings to the site build, and the Pages workflow SHALL restore and save the site's Astro cache directory between runs. The managed `.env.example` SHALL document both build settings, their defaults and their effect on canonical URLs, the sitemap and robots output, and SHALL document the optional email settings with the provider unset. The Compose file SHALL pass the email settings to the API with empty defaults, so an unconfigured project starts with email delivery reported as not configured. For `--cloudflare` projects the managed `worker/.dev.vars.example` SHALL default local development to the `log` email provider, and a newly generated user-owned `worker/wrangler.jsonc` SHALL contain a commented, optional `send_email` binding example.

#### Scenario: Starter deployment files
- **WHEN** a starter project is generated
- **THEN** its proxy carries the no-cache, upload-limit, `/_astro/` cache and `/_headers` rules, its Compose builder mounts the cache volume and receives both build settings, and its `.env.example` documents the build and email settings

#### Scenario: A no-site project is generated
- **WHEN** a project without a site is generated
- **THEN** its proxy carries the cache rule and its Compose file has no builder and no builder cache volume

#### Scenario: Project starts without email settings
- **WHEN** a project is generated and started with an `.env` copied from `.env.example`
- **THEN** the API starts with email delivery reported as not configured

### Requirement: Cloudflare operator credentials stay in a private file
Cloudflare generation SHALL deliver managed `docs/cloudflare-operator.env.example` with credential-free placeholders for account ID, D1 ID, token and Worker configuration. The private runtime copy `.lace/cloudflare-operator.env` SHALL be ignored and user-owned, absent from the managed upgrade inventory and never generated with a usable token. Generated `.env.example` SHALL NOT invite storing the remote token in root dotenv; local Cloudflare configuration SHALL remain available. Generation without Cloudflare SHALL deliver no operator example and no remote credential placeholders encouraging implicit Wrangler loading. Generated `cf:*` scripts SHALL remain local-only.

#### Scenario: Fresh Cloudflare project
- **WHEN** generation runs with Cloudflare in any site mode
- **THEN** the example is credential-free, classified and hashed, the runtime copy is ignored, and local `cf:*` scripts select only simulated resources

#### Scenario: Non-Cloudflare generation
- **WHEN** generation runs without Cloudflare
- **THEN** no private operator example is delivered and local generation remains account-free

### Requirement: Template upgrades preserve user-owned files
A template upgrade SHALL change only managed files, through the existing plan/apply procedure with deterministic managed hashes. A modified managed file, or a user file at a new managed path, SHALL be reported as a conflict and apply SHALL write nothing. An upgrade SHALL keep the project's recorded site mode and SHALL never create, change or delete files under the site, `lace.config.ts`, README, `.env`, `.env.local`, `.lace/cloudflare-operator.env` or `worker/wrangler.jsonc`; changing site mode requires generating a fresh project and moving configuration manually. Upgrade instructions SHALL state the manual steps for user-owned files and SHALL NOT create, change or deploy remote resources.

#### Scenario: Upgrade with unmodified managed files
- **WHEN** a project with unmodified managed files and edited user files is upgraded to the current template generated with the same site mode and Cloudflare selection
- **THEN** managed files equal the new template, user-owned bytes are unchanged and a following plan reports no changes

#### Scenario: Modified managed file or occupied managed path
- **WHEN** a managed file was edited by the operator or a user file occupies a new managed path
- **THEN** the plan reports the conflict and apply changes nothing

### Requirement: Generated project starts the release's packaged runtimes

The generated project SHALL include documented commands to run its Node development API and Astro site with its own `lace.config.ts`, and a Docker Compose production configuration that uses the release's exact versioned API and builder image references by default and supplies the generated configuration to the API. Generated package dependencies SHALL select exact compatible release package versions without development placeholders or local acceptance substitutions. Operators SHALL be able to override image references explicitly. The default template SHALL identify the release and its installation channel and SHALL explain that these coordinates become downloadable only after owner publication. The project SHALL keep editable admin and engine source outside its tree and SHALL require no consumer build of the Lace API or builder images.

#### Scenario: Generated Node development
- **WHEN** a user installs the generated project and runs its documented Node development command after setting required local values
- **THEN** the API loads that project's `lace.config.ts` and serves its API without importing the Lace source workspace

#### Scenario: Generated Compose deployment
- **WHEN** the matching release has been published and a user supplies required secrets to the generated Compose configuration
- **THEN** default matching API and builder image references start services using the generated project's configuration and persistent data without copying engine or admin source into the project

#### Scenario: Explicit image override
- **WHEN** an operator supplies compatible API and builder image overrides
- **THEN** Compose uses those references while preserving generated configuration mounts and persistence behavior

#### Scenario: Unpublished release preparation
- **WHEN** a contributor generates a project before the prepared release set is published
- **THEN** the guide identifies its exact release coordinates and publication prerequisite without claiming registry availability or directing ordinary consumers to manual tarball substitutions

### Requirement: Upgrade instructions start at the latest published template

The generated `.lace/upgrade-instructions.json` SHALL describe the database and configuration steps from the supported published origin to the target template. Template 0.54.0 SHALL start from published 1.1.0 template 0.53.0 and cover coordinated backup and recovery, matching artifacts, the one forward migration on SQLite and D1, configuration checks and rebuilding the site. The managed operations guide SHALL describe the baseline and name only checked-in migrations. The Cloudflare guide SHALL explain provisioning the publication queue, applying producer and consumer configuration to the operator-owned Wrangler file, preserving the optional Images binding, and redeploying. Older published procedures SHALL remain available as release-specific guidance.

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

### Requirement: Delivered guides describe the current and supported releases

The generator SHALL deliver as managed, classified and hashed files the operations guide, the Astro site guide, the MCP guide and the scenario guides: both Compose guides in every site mode and the Cloudflare guide only with `--cloudflare`. Mode and Cloudflare rendering SHALL omit links to absent files and references to unavailable scripts. Generator completion output SHALL link to the scenario entry points. The guides and the user-owned README SHALL direct operators to `lace add block` for installing, updating and scaffolding block components. The Compose guides SHALL instruct operators to stop `api` and `dispatcher` before a host command that opens the SQLite database and to start them again afterwards. The Cloudflare guide SHALL document the local consumer journey, local and remote doctor, recovery and the deploy-hook provider prerequisite. The guides SHALL explain email provider selection, the Workers Paid requirement and sending-domain onboarding for the Cloudflare provider, the Resend option, SMTP transport security, the Settings test action and the runtime's mechanism for setting secrets. The Astro site guide SHALL document `site.global()` and its fallback, `site.seo()`, `site.url`, `<LaceSeo>`, sitemap and robots helpers, the `anchor`, `className` and typed `settings` block props, every built-in block, image variants, placeholders, lightbox and link precedence. The operations guide SHALL describe the styling contract, the asset cache lifetime, the builder cache and how to reset it, and the Pages workflow cache.

The 1.2.0 guides SHALL describe the direct upgrade from 1.1.0. The 1.0.0-to-1.1.0 and RC5-to-1.0.0 procedures SHALL remain in release-specific documentation. Generated guides SHALL name only checked-in migrations.

#### Scenario: Deterministic delivered guide variants
- **WHEN** generation runs twice for each of the three site modes with and without Cloudflare
- **THEN** trees, managed guide hashes and manifests match the reviewed snapshots for that variant

#### Scenario: Host database command while the Compose stack runs
- **WHEN** an operator follows a generated Compose guide to sync configuration or reissue a setup token after starting the Compose API
- **THEN** the guide directs them to stop `api` and `dispatcher`, run the host command, and start the services again

#### Scenario: No unsupported release history in delivered guides
- **WHEN** a project is generated for 1.1.0 in any site mode with or without `--cloudflare`
- **THEN** delivered upgrade steps start at 1.0.0 and every migration named by the guides is checked in

### Requirement: Generated Node guides provide distinct development and production ingress
All site modes, with or without Cloudflare support, SHALL ship an explicitly
selected managed development Compose file. The generated `pnpm dev:api`
command SHALL use it to publish the local API on loopback at
`LACE_API_PORT` (default 3000) and start the existing development services.
`pnpm prod:start` and the documented production setup command SHALL use the
production Compose definition without the development file. Development
and production commands SHALL retain the same project configuration and
persistent services.

The production guide SHALL describe first-administrator setup and build-token
creation through Nginx before any builder or dispatcher is started. It SHALL
document `LACE_PUBLIC_BASE_URL` as the public HTTPS origin and
`LACE_API_BASE_URL` as the HTTP endpoint used by host CLI requests and manual
Astro builds, with the public HTTPS ingress as the documented production
value. It SHALL document the loopback Nginx upstream, an explicit alternate
ingress configuration, and the internal builder endpoint. Host commands
that directly open SQLite SHALL continue to follow the stopped-service
procedure.

The upgrade guidance SHALL identify removal of the production API host
port and the new Nginx default, direct existing installs to migrate proxy and
host HTTP endpoints, and require a check of the resolved port bindings
after recreating the services. Existing managed-file conflicts SHALL be
handled through the normal upgrade review flow. User-owned overrides and
`.env` SHALL remain operator-controlled.

#### Scenario: A generated project starts local development
- **WHEN** the operator runs `pnpm dev:api` using the generated local settings
- **THEN** the local API and admin respond on the configured loopback development port

#### Scenario: A new production installation needs its first build token
- **WHEN** the operator follows the production setup guide before issuing a build token
- **THEN** Nginx can reach the migrated API, so the operator can open the admin, complete setup, sign in and create the token for a configured site before starting the full stack

#### Scenario: An installation used the old production API port
- **WHEN** its operator follows the upgrade guidance
- **THEN** the operator can move the proxy and host consumers to the supported ingress, recreate the stack and verify that the former direct API mapping is absent

### Requirement: Generated Node Compose uses a prebuilt storage image

The managed Node Compose file SHALL use the repository's pinned SILO reference and optional `LACE_MINIO_IMAGE` override in every site mode, including projects with optional Cloudflare support. The generated `.env.example` and deployment guides SHALL explain the override and identify the generated template upgrade and coordinated volume backup procedure for existing installations. The default development and production commands SHALL pull or reuse the storage image, with no consumer MinIO build. The current template and managed inventory SHALL omit `deploy/minio.Dockerfile`. Existing projects SHALL receive the updated managed files through the established hash and conflict rules, preserving the user's `.env`, deployment data, and user-owned source.

#### Scenario: A fresh project is generated
- **WHEN** a user generates a project in any site mode and follows its Node Compose workflow
- **THEN** the `minio` service uses the shared image selection, and the generated project contains no MinIO build recipe

#### Scenario: A deployed project's managed MinIO Dockerfile is unedited
- **WHEN** the operator reviews an upgrade from a supported template that still manages `deploy/minio.Dockerfile`
- **THEN** the plan proposes the Compose replacement and deletion of that unchanged Dockerfile with the existing private service and volume identity preserved

#### Scenario: The managed MinIO Dockerfile was edited
- **WHEN** the baseline owns `deploy/minio.Dockerfile`, its working copy differs, and the target omits it
- **THEN** the upgrade reports a conflict, and applying that plan changes neither the edited file nor the deployment

### Requirement: Generated projects support optional protected draft preview
Generated starter and existing-site projects SHALL include the managed Node
development and VPS configuration and version-matched instructions needed to
opt in to preview. Cloudflare projects with a configured site SHALL document
activation for their standard deployed Worker, including the required preview
hostname, dedicated workflow, preview cron and private R2 binding. Default
configurations SHALL leave preview disabled and require no new secrets or
resources for normal startup. No-site projects SHALL omit preview-specific
deployment assets and activation instructions. Existing installations SHALL
be able to adopt the managed changes through the normal upgrade flow, with
operator-owned settings and source preserved.

#### Scenario: Generated project opts in to local Node preview
- **WHEN** an operator follows the generated development guide for a starter or compatible existing site
- **THEN** the preview is available while the normal local API, Admin, storage and site development commands remain usable

#### Scenario: Generated project opts in to hosted preview
- **WHEN** an operator applies the matching upgrade or uses a fresh template and follows the selected VPS or deployed Cloudflare guide
- **THEN** preview is available through the ordinary production entry point using the selected site's source and public base path

#### Scenario: Generate without a connected site
- **WHEN** a no-site project is generated with or without Cloudflare support
- **THEN** no preview runner, workflow, ingress configuration or preview opt-in instructions are emitted
