# Alpha Release Artifacts

## Purpose

Defines the coherent experimental Lace package and container artifacts that operators can prepare locally and later publish without depending on an engine checkout in consumer projects.

## Requirements

### Requirement: Release coordinates form one compatible release set
The release definition `release/alpha.json` SHALL identify an exact release version, generator version, ownership template version, npm channel, public package names, API/builder image coordinates and platforms, source repository and the versions already published. Every version recorded as published SHALL remain recorded and immutable. The candidate SHALL include every public package, including `@lacecms/mcp`, with its matching npm channel, npm scope `@lacecms`, generator `create-lace`, and images `ghcr.io/lacecms/api` and `ghcr.io/lacecms/builder`. Preparation SHALL reject a candidate version that is recorded as published, inconsistent versions, missing runtime dependencies and runtime dependencies on private workspace packages. Generated package dependencies, image defaults, runtime image version defaults, block-registry package requirements and the versioned installation commands in delivered consumer guides SHALL match the candidate. The selected ownership template version SHALL match the generator and upgrade metadata. Advancing ownership guidance SHALL NOT implicitly select or publish a new package/image version; a new candidate is selected only by an explicit release session. Applications, test-utils and the workspace root SHALL remain private. Selecting an unpublished version SHALL rely on registry metadata checked on a recorded date as availability evidence only, never as a reservation.

The release contract SHALL accept exact stable major.minor.patch versions on `latest` and exact `alpha.N` and `rcN` prerelease spellings on `next` (for example `0.1.0-rc1`), reject malformed or conflicting coordinates, keep verifying saved inventories of published versions, and refuse implicit changes to the selected version or channel. Only the owner’s stable publication operation SHALL move npm `latest`.

#### Scenario: Matching release metadata
- **WHEN** all selected package, template, guide and image settings agree with the release definition
- **THEN** preparation identifies the complete compatible set with its source revision and selected channel

#### Scenario: Incomplete or mismatched graph
- **WHEN** a consumer runtime dependency has another Lace version or depends on a private workspace member
- **THEN** preparation fails with the affected dependency before reporting a complete artifact set

#### Scenario: Published version reused
- **WHEN** the release definition's candidate version equals a version recorded as already published
- **THEN** validation fails before any build or pack and the published artifacts are left unchanged

#### Scenario: Stale delivered coordinates
- **WHEN** a generated dependency, image default, runtime image version default, block-registry requirement or versioned guide command still names a different release version
- **THEN** validation fails and identifies the stale coordinate instead of rewriting files

#### Scenario: Requested release candidate spelling
- **WHEN** coherent unpublished coordinates select a version such as `1.1.0-rc1`
- **THEN** preparation accepts the version and finalization derives tag `v1.1.0-rc1` without changing npm channel `next`

#### Scenario: Stable set selected

- **WHEN** the definition selects an unpublished stable version on `latest` with the matching generator, independent template revision and all packages and images aligned
- **THEN** preparation accepts the set and the plan shows the exact stable coordinates and the matching version tag

#### Scenario: Channel disagrees with version

- **WHEN** a stable version selects `next` or a prerelease selects `latest`
- **THEN** preparation and any owner action using a mismatched inventory fail before writing or publishing artifacts

### Requirement: Packed artifacts are complete external packages
Packed public packages SHALL contain resolvable compiled ESM exports and declarations, declared executable entry points where applicable, checked-in database migrations where required, the generator's complete classified templates, and, in the Cloudflare platform package, the compiled admin application of the same source revision in its packaged admin directory. All packed Lace dependency references SHALL resolve to the exact release version; packed third-party dependencies SHALL resolve to concrete registry-compatible versions. Packed dependency metadata SHALL NOT contain `workspace:`, `catalog:`, source-checkout paths or test-only tarball overrides. Packed export maps SHALL NOT contain the repository's `@lacecms/source` export condition or any export target outside compiled output and declared data files; release preparation SHALL remove the condition from the staged manifest so that each packed export map equals the repository export map without it. Archives SHALL exclude credentials, local runtime data, test fixtures, editable admin source and node_modules.

#### Scenario: External archive use
- **WHEN** an operator inspects and extracts the prepared archives outside the engine checkout
- **THEN** declared exports, CLI executables, migration inventory, template assets and packaged admin assets are present and dependency metadata resolves through the public registry

#### Scenario: Missing asset or local dependency
- **WHEN** an archive omits a declared entry point, migration or the packaged admin entry document, or references a workspace/local acceptance artifact
- **THEN** verification fails with the package and missing or invalid item identified

#### Scenario: Source condition is removed before packing
- **WHEN** release preparation stages a package whose repository exports
  declare `@lacecms/source` conditions, including a subpath whose remaining condition
  is only `default`
- **THEN** the packed manifest has no `@lacecms/source` key at any depth, the
  single-`default` export collapses to its target string, and archive
  verification passes

#### Scenario: A source path reaches an archive manifest
- **WHEN** an archive's manifest still exports a path under `src/`
- **THEN** archive verification fails naming the package and the invalid
  export path

### Requirement: Runtime images ship compatible compiled applications
The prepared API image SHALL include the matching compiled admin assets, API, dispatcher, migration capability, bucket initializer and runtime dependency graph. The builder image SHALL include its fixed-command compiled service and pinned consumer-build toolchain. Images SHALL retain generated-project configuration mounts, persistent storage interfaces, explicit migrations and existing fixed-command build semantics. Final image filesystems SHALL exclude registry credentials, local data, Git history, application test fixtures and editable admin source. Supported platforms SHALL be listed explicitly; preparation SHALL build and smoke-test `linux/amd64` and `linux/arm64` separately before claiming both. Image version/source metadata SHALL agree with the artifact inventory.

#### Scenario: Prepared runtime inspection and smoke
- **WHEN** each declared platform image is inspected and exercised with the generated configuration interfaces
- **THEN** compiled entry points, admin assets, migrations and required native dependencies work for that platform and report matching release metadata

#### Scenario: Platform preparation failure
- **WHEN** a declared image platform fails its build or runtime smoke check
- **THEN** preparation fails and identifies the platform without recording unsupported coverage as successful

### Requirement: Release image pnpm matches the workspace pin

Every release Docker stage that installs pnpm SHALL select the exact version declared by the Lace workspace's package manager pin. Release model validation SHALL identify any affected Dockerfile that uses a floating or mismatched version.

#### Scenario: Checking image toolchain drift

- **WHEN** `release:check` inspects an otherwise coherent release with a floating or different pnpm version in a release Docker stage
- **THEN** it fails and identifies the affected Dockerfile

### Requirement: Release consumer verification works with a cold metadata cache

Package preparation and exact-artifact acceptance SHALL verify their disposable consumer lockfiles with frozen installs and the existing supply-chain policy checks. With the configured public npm registry reachable, these installs SHALL be able to retrieve the registry metadata they require without a prepopulated pnpm metadata cache.

#### Scenario: Missing cached metadata

- **WHEN** a disposable release consumer's frozen install needs registry metadata absent from the pnpm cache
- **THEN** it retrieves the metadata, verifies the locked versions and continues only if verification succeeds

#### Scenario: Lockfile or policy violation

- **WHEN** the frozen consumer lockfile disagrees with its manifests or a locked package fails the applicable pnpm policy
- **THEN** the stage fails without changing the frozen lockfile or writing a successful release inventory or acceptance receipt for that operation

### Requirement: Preparation produces an auditable recoverable inventory
Local preparation SHALL run on Node whose major version is 24 or later, with pnpm 12 or later and the frozen dependency lockfile. It SHALL reject an older or unparseable Node version or an older or unparseable pnpm version before claiming the output destination. An eligible Node newer than the tested CI/Docker baseline SHALL NOT be described as compatibility tested. Preparation SHALL record one source revision for the package/image set, and produce a machine-readable inventory of package names/versions/archive checksums and image coordinates/platforms/local identifiers or archive checksums. It SHALL distinguish a successful complete set from a partial or failed run and SHALL not overwrite a completed output set implicitly. Independent preparations SHALL use distinct output locations or refuse a collision. A release-eligible inventory SHALL require a clean reviewed source revision; a dirty working-tree preview SHALL be explicitly marked ineligible for publication. Local image identifiers SHALL NOT be described as remote registry digests.

#### Scenario: Eligible Node
- **WHEN** local preparation starts with Node `24.12.0`, `24.22.1` or a later major version and pnpm `12.3.4`, `12.3.5` or a later major version
- **THEN** the toolchain gate accepts it and preparation continues with its remaining checks

#### Scenario: Ineligible toolchain
- **WHEN** local preparation starts with Node `23.11.0`, an unparseable Node version or pnpm `11.9.9` or an unparseable pnpm version
- **THEN** it fails with guidance naming Node 24 or later and pnpm 12 or later, and the output destination is not claimed

#### Scenario: Complete clean preparation
- **WHEN** packages and every selected image platform are successfully prepared from the same clean source revision
- **THEN** the inventory records their versions, checksums, platforms and revision and reports preparation success

#### Scenario: Failure or concurrent output collision
- **WHEN** preparation fails midway or another run already owns the output destination
- **THEN** no complete inventory is advertised and the operator receives an actionable retry or distinct-output instruction

#### Scenario: Working-tree preview
- **WHEN** a contributor explicitly prepares uncommitted changes for local verification
- **THEN** the inventory labels the set as a preview and publication-ineligible rather than claiming it represents the reviewed Git revision

### Requirement: Publication is a separate owner-operated action
Build, pack, inspection and dry-run procedures SHALL NOT publish npm packages, push images, create remote releases or change registry visibility. The release guide SHALL list prerequisites, local verification commands, exact artifact inventory, package publication in dependency order with public access and the validated inventory channel, matching image publication and public visibility, and incomplete-publication recovery. It SHALL require rechecking authorization and availability of unscoped `create-lace` before a publication and stop on a conflicting owner. Credentials SHALL be supplied through the operator's registry authentication outside artifacts and generated files. The guide SHALL distinguish artifact preparation, exact-artifact consumer and security acceptance, and an actual public release.

#### Scenario: Preparation without authentication
- **WHEN** a contributor runs preparation or its dry-run without npm/GHCR publishing credentials
- **THEN** no remote mutation is attempted and local artifacts or a plan are produced

#### Scenario: Generator name has another owner
- **WHEN** the owner checks `create-lace` and the name is occupied without publishing permission
- **THEN** publication stops and requires an explicitly reviewed naming/template adjustment instead of silently claiming the name

#### Scenario: Partial public publication
- **WHEN** the owner successfully publishes only part of the reviewed set
- **THEN** the guide directs them to verify existing immutable artifacts and resume missing items without overwriting versions or announcing the set as complete

#### Scenario: Stable publication resumes

- **WHEN** an authorized owner resumes partial stable publication from the same inventory
- **THEN** matching immutable packages are reused, missing packages use the stable channel, conflicting bytes stop publication, and the receipt covers every package on that channel before completion

#### Scenario: A newer stable version has taken the channel

- **WHEN** a retry observes that a later stable version owns `latest`
- **THEN** it reports the dist-tag conflict and leaves the later version selected

### Requirement: GitHub finalization preserves artifact identity and evidence
A separate owner-operated GitHub release command SHALL default to a read-only plan and SHALL require explicit apply to create or publish a release. It SHALL derive repository, version and source revision from a verified complete publication-eligible inventory and accepted exact-artifact evidence. The release tag SHALL be `v<artifact-version>` and SHALL resolve to the artifact source commit already available in the remote source repository, not the operator's current HEAD. An existing different tag or conflicting release SHALL cause refusal without overwriting it.

Finalization SHALL verify every immutable npm version in the selected inventory and both multi-platform images against the selected inventory, independently of local receipt existence and the current npm dist-tag. Partial publication, authentication failure or unavailable verification SHALL prevent final publication. It SHALL create or resume a matching draft, attach allowlisted inventory, acceptance and complete npm/image publication JSON reports, verify remote attachment bytes and then publish it with the inventory’s release kind. Stable versions SHALL be regular releases and become latest on first finalization. Prereleases SHALL be marked prerelease and excluded from latest. It SHALL never rebuild, repack, publish npm packages, push images or force-move tags. Matching reruns SHALL be idempotent; conflicting published bodies/assets SHALL be reported rather than silently replaced. Local reports SHALL record the remote release URL, tag/commit and verified attachment hashes.

Attachments SHALL contain reviewed public evidence only, preserving source identity and original acceptance facts. Environment files, credentials, private logs and arbitrary files SHALL never be uploaded. Acceptance output SHALL have a durable machine-readable file under the selected artifact directory after successful acceptance and cleanup of the temporary test environment; failed runs SHALL NOT produce a success receipt.

#### Scenario: Complete set finalized
- **WHEN** explicit apply is requested and source, all registry artifacts, acceptance and attachment bytes match
- **THEN** the versioned release exposes the concise changelog entry and verified JSON attachments, with a local finalization receipt

#### Scenario: Some packages or one image are missing
- **WHEN** publication receipts cover a subset or remote checks cannot establish the complete exact set
- **THEN** no release is published and local artifacts remain available for publication recovery

#### Scenario: Tag names another source revision
- **WHEN** the version tag exists but resolves to a different commit
- **THEN** finalization fails before changing tags, releases or attachments

#### Scenario: Upload was interrupted
- **WHEN** a matching draft exists with only some expected matching attachments
- **THEN** explicit apply resumes missing attachments, verifies all bytes and publishes only after the full handoff is complete

#### Scenario: Preview without publishing permission
- **WHEN** the command runs without explicit apply
- **THEN** it reports the intended release and verification results or missing prerequisites without creating tags, drafts, attachments or local publication receipts

#### Scenario: Stable finalization finds an incompatible release

- **WHEN** the selected stable tag already has a published GitHub release marked prerelease
- **THEN** finalization reports the mismatch and preserves the existing release and evidence

### Requirement: Cleanup deletes only explicitly selected recoverable release state
A cleanup command SHALL default to a non-mutating preview listing selected paths, estimated bytes and unmet prerequisites. Explicit apply SHALL be required for deletion. The artifact selection SHALL be an explicitly named child directory of this repository's `.release-artifacts`; the root itself, paths outside it, tracked source files, symlink escapes and wildcard/global selection SHALL be refused. Extra local evidence directories SHALL require explicit bounded selection. Other release versions and development data SHALL be untouched.

Before deleting the selected release set, cleanup SHALL freshly verify complete exact npm/image publication and a published GitHub release of the matching stable or prerelease kind with the correct tag/source, notes and required byte-verified reports. Local receipts or `publishedVersions` alone SHALL NOT authorize deletion. Incomplete, mismatching, inaccessible or unauthenticated verification SHALL cause refusal without deletion. Active preparation, publication, acceptance or another cleanup SHALL prevent concurrent deletion. Interrupted deletion SHALL report its remaining scope and support safe retry without confusing missing local files with a different release; an already absent selected directory SHALL be a no-op.

The optional acceptance-stack cleanup SHALL require separate explicit selection. It SHALL validate the named stack state and stop/remove its containers and volumes through the existing acceptance-stop behavior before removing `.lace-acceptance`. Invalid state or stop failure SHALL leave the directory intact. Preview SHALL neither stop containers nor remove files. Cleanup SHALL NOT edit the changelog, tracked notes/receipts, OpenSpec history or arbitrary temporary directories, and SHALL NOT prune Docker/global package caches.

#### Scenario: Published version cleaned
- **WHEN** explicit apply selects one fully verified published release with remotely preserved evidence and no active operation
- **THEN** only its selected local artifact/evidence directories are removed and the report identifies the version and remote release URL

#### Scenario: Partial or unverifiable handoff
- **WHEN** a required asset is missing, a checksum differs, publication is partial or a remote check fails
- **THEN** cleanup refuses before deletion and lists the unmet prerequisite

#### Scenario: Unsafe path or operation collision
- **WHEN** selection escapes the allowed root, includes tracked files or overlaps an active release operation
- **THEN** cleanup refuses and leaves both the selected and unrelated data unchanged

#### Scenario: Acceptance environment is active
- **WHEN** acceptance cleanup is explicitly selected with valid named state
- **THEN** only that stack is stopped and removed before its directory is deleted; an ordinary artifact cleanup does not stop it

#### Scenario: Interrupted cleanup retried
- **WHEN** deletion failed after removing some selected files and the same verified cleanup is retried
- **THEN** the remaining scope is checked against the recorded release identity and remote evidence before removal, without rebuilding or modifying registry artifacts

### Requirement: A selected candidate is ready only with its own fresh evidence
A selected candidate SHALL be declared publication-ready only after its clean reviewed shipping revision passes full workspace and root tests, MCP compatibility checks, root typecheck, Oxlint, Oxfmt, generated OpenAPI verification, strict OpenSpec validation, documentation checks/build/variants and the existing dependency/license audit policy. Explicitly dispositioned advisories SHALL remain visible in the evidence; new audit exceptions SHALL NOT be silently accepted or described as zero vulnerabilities. That revision, built with the pinned toolchain, SHALL produce a complete inventory of every public package archive and both API/builder images for `linux/amd64` and `linux/arm64`, followed by independent saved-artifact verification and fresh exact-artifact acceptance on generated Node and local Cloudflare consumers.

Evidence SHALL identify the source revision/fingerprint, inventory path and SHA-256, package hashes, image identifiers, harness revision, commands/results and actual platform/runtime coverage. Source-only tests, saved-artifact acceptance, platform coverage and real VPS/Cloudflare deployment SHALL be identified separately; local image identifiers SHALL NOT be called registry digests. Evidence of another candidate SHALL NOT establish this candidate's acceptance. Release notes and upgrade guidance SHALL describe the changes since the previous published release, the actual forward migrations, coordinated package/image/source adoption and backup-based rollback without promising a package-only downgrade or claiming a migration that is not shipped.

Preparation SHALL NOT publish npm packages, push images, create GitHub tags/drafts/releases, deploy remotely or delete historical release state. The handoff SHALL identify the exact saved bytes, source, evidence and commands for the owner's later publication; missing publishing authentication SHALL be recorded as an owner prerequisite without preventing credential-free local preparation. Missing or failing checks SHALL leave readiness incomplete with sanitized diagnostics, and any rebuilt set SHALL use a distinct output. Existing per-artifact locks and collision refusal SHALL remain enforced.

#### Scenario: Complete candidate prepared
- **WHEN** source gates, both-platform preparation, independent verification and saved-artifact acceptance succeed for the selected candidate
- **THEN** the handoff identifies the exact ready inventory and acceptance evidence, with owner publication and real-deployment prerequisites listed separately

#### Scenario: Evidence of another candidate offered
- **WHEN** only an earlier candidate's inventory, receipts or source-only test results are available
- **THEN** they remain historical or source-only evidence and the selected candidate's acceptance remains outstanding

#### Scenario: A required check fails
- **WHEN** a source gate, image platform smoke, verification or exact-artifact journey fails
- **THEN** readiness remains incomplete, diagnostics are retained and no success receipt is written

#### Scenario: Publishing permissions are unavailable
- **WHEN** read-only registry checks cannot establish npm or GHCR publishing rights
- **THEN** local credential-free preparation continues and the handoff records authenticated rights checks as a prerequisite for publication

#### Scenario: Concurrent operation
- **WHEN** preparation or publication already owns the selected artifact lock or the output already contains a saved set
- **THEN** another operation refuses without replacing the saved set or bypassing the lock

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

### Requirement: Release prose is concise and comes from one changelog entry
The repository SHALL maintain a root changelog with one uniquely identifiable entry per documented release version. The same entry SHALL supply the corresponding GitHub Release description, allowing only link normalization needed for GitHub rendering. Entries SHALL name the important user-visible changes, incompatibilities and required upgrade actions in clear, concise language. Routine internal work, task identifiers, test counts, checksums and detailed acceptance logs SHALL stay outside release prose. The editorial target SHALL be 3–6 single-sentence bullets and normally 60–120 words; completeness and readability SHALL take priority over a mechanical word limit. Detailed compatibility/migration instructions SHALL remain linked permanent documentation. Entries SHALL NOT imply publication or deployment verification from preparation alone.

#### Scenario: A release is described briefly
- **WHEN** a release's notes are written to the changelog
- **THEN** the entry covers its important user-visible changes and coordinated upgrade requirements without duplicating the acceptance report

#### Scenario: Important upgrade action needs detail
- **WHEN** a change requires coordinated packages or a migration/rollback procedure
- **THEN** the short entry explicitly names the action and links to the full procedure rather than omitting it to meet a word target

#### Scenario: Missing or ambiguous entry
- **WHEN** the selected version has no changelog entry or has duplicate entries
- **THEN** GitHub release finalization refuses before any remote mutation

### Requirement: Stable publication requires candidate-specific owner approval

Before stable publication the owner SHALL attest to the qualified inventory and its exact-artifact acceptance receipt, record the real VPS and Cloudflare deployment and coordinated restore outcomes under the existing verification checklist, disposition residual risks and approve that candidate explicitly. Local preparation SHALL produce a handoff identifying completed checks and outstanding owner steps. A rebuilt set SHALL require its own evidence.

#### Scenario: Only local verification is complete

- **WHEN** the candidate passes both local runtimes but the owner has not completed real deployment and restore verification or approved the inventory
- **THEN** the handoff identifies the outstanding checks and stable publication remains pending

#### Scenario: Owner approves the rehearsed candidate

- **WHEN** both deployment paths and restores have been verified and the owner approves the matching source and inventory digest
- **THEN** the owner may publish those saved bytes and finalize the regular GitHub release after independent registry verification

### Requirement: CMS 1.1.0 selects one stable artifact set

The CMS 1.1.0 release plan SHALL select all sixteen public npm packages at `1.1.0` on `latest`, API and builder images at `1.1.0` for `linux/amd64` and `linux/arm64`, and the regular GitHub release `v1.1.0`. The generator SHALL report ownership template `0.53.0`. Package manifests, generated dependency coordinates, runtime versions, image defaults, registry requirements and current documentation SHALL agree with that plan. The publication record SHALL preserve the verified 1.0.0 release identity. Qualification SHALL bind its results to a complete clean-source 1.1.0 inventory. The existing owner approval, publication and cleanup workflow applies.

#### Scenario: The next stable release is planned
- **WHEN** the release model validates the selected 1.1.0 candidate and renders a publication plan
- **THEN** it reports the agreed package, image, template, channel and tag coordinates without registry writes

#### Scenario: Evidence comes from a different artifact set
- **WHEN** an operator presents a receipt for 1.0.0, a preview build or a different 1.1.0 inventory
- **THEN** it cannot qualify the selected 1.1.0 inventory

### Requirement: CMS 1.2.0 selects one stable artifact set

The 1.2.0 definition SHALL select sixteen public npm packages on `latest`, the API and builder images for linux/amd64 and linux/arm64, generator template 0.54.0 and GitHub tag v1.2.0. Candidate coordinates in packages, images, block requirements, generated projects and current documentation SHALL agree. Published 1.1.0 SHALL be recorded with its immutable identities. The build handoff SHALL identify the source revision, inventory and pending qualification steps.

#### Scenario: The owner builds without separate verification

- **WHEN** preparation succeeds from the clean shipping commit
- **THEN** the owner receives the complete local inventory, package and image archives and commands to verify and publish those same files
- **AND** the handoff reports independent acceptance and live publication as pending

#### Scenario: Preparation fails partway

- **WHEN** the full build cannot finish a required package or image stage
- **THEN** the release tooling reports the failure and the handoff identifies the incomplete build without claiming a complete candidate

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

### Requirement: CMS 1.2.1 selects one stable patch artifact set

The release definition SHALL select all fifteen public scoped packages and `create-lace` at 1.2.1 on npm `latest`, template 0.55.0, the API and builder images tagged 1.2.1 on linux/amd64 and linux/arm64, and regular GitHub release v1.2.1. Package, runtime, block, generator, image and current guide coordinates SHALL agree. Published history SHALL include 1.2.0 and preserve its immutable release record.

#### Scenario: Owner receives source preparation

- **WHEN** the 1.2.1 source changes are ready for the owner
- **THEN** the handoff supplies commands for clean-source preparation, verification, exact-artifact acceptance, registry dry runs, publication and GitHub finalization using one inventory
- **AND** build, qualification and publication status reflect only operations actually performed

### Requirement: Stable acceptance cannot omit an upgrade origin

For 1.2.2 and each subsequent stable target the release evidence reader SHALL require version 2 evidence with both `stableUpgrades.node` and `stableUpgrades.cloudflareLocal`. The trusted target policy SHALL identify the published direct origin and expected migration outcome independently of the submitted receipt. A missing or inconsistent policy SHALL block qualification. Historical releases SHALL remain verifiable under their original rules.

#### Scenario: An unseen stable version is selected

- **WHEN** a new stable target lacks an applicable reviewed origin or uses a policy for another target
- **THEN** validation fails with the affected version even if all shared journeys passed

#### Scenario: A future stable target has complete evidence

- **WHEN** an independently configured successor supplies the correct inventory, all applicable journeys and both matching populated upgrade and restore proofs
- **THEN** validation succeeds without adding its version to a runner or validator allowlist

#### Scenario: An incomplete report would authorize publication

- **WHEN** either runtime lacks a restore result, reports the wrong origin revision, generator digest, image identities or migration result, or the receipt claims a legacy schema
- **THEN** the evidence is rejected before it can authorize publication or cleanup

#### Scenario: A saved historical release is verified

- **WHEN** the current target changes and an operator verifies an eligible historical receipt
- **THEN** verification retains its original schema, journey set, origin and migration rules, including the RC5 cutover and the single 0007 migration for 1.2.0

### Requirement: The 1.2.2 publication record distinguishes shipped artifacts and deployment evidence

The maintained publication record SHALL identify the 2026-12-04 release, tag `v1.2.2`, template 0.56.0, source revision, four public evidence assets and their SHA-256 digests, the generator archive digest, all sixteen npm integrities, both image indexes and platform digests, and the matching local acceptance scope. Publication SHALL preserve earlier records and require separate evidence for real deployments, restores and owner approval.

#### Scenario: Maintainer verifies the release

- **WHEN** the maintainer follows the release guide, compatibility table or roadmap
- **THEN** each identifies the same published set, whose inventory and receipt match the tagged source and whose 32 local journeys and two-platform image smoke checks remain distinct from real infrastructure checks

#### Scenario: An asset or owner result is missing

- **WHEN** an asset contradicts the tagged inventory or a real-environment check has no supporting result
- **THEN** the contradictory asset prevents recording a verified set and any unsupported check remains unverified

#### Scenario: Published version remains selected between releases

- **WHEN** the immutable publication record exists before selection of a successor
- **THEN** fresh publication-eligible preparation of that version is refused, saved evidence stays readable and no new candidate is selected implicitly
