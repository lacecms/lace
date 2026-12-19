# Cross-runtime Product Verification

## Purpose

Defines reproducible local verification that Lace's two runtime compositions preserve the same editorial, public-content and static-site behavior before the stable contract freeze.

## Requirements

### Requirement: Local verification runs both runtime contracts
The project SHALL expose one documented local verification command that runs the same repository cases against migrated SQLite and local D1 and the same API scenarios against Node and local Worker composition roots. API scenarios SHALL share seed inputs and expected response fixtures, and SHALL validate status, relevant headers and shared response schemas as well as fixture content. Verification SHALL use isolated owned state, fail on any required failed or skipped scenario, and clean up its processes and resources on success or failure without deleting ordinary development data. No infrastructure credential or remote mutation SHALL be required.

#### Scenario: Both runtimes conform
- **WHEN** the local verification command runs with its documented local prerequisites
- **THEN** SQLite and local D1 repository cases and Node and Worker API cases pass against identical expectations and the command reports each runtime's result

#### Scenario: A runtime diverges
- **WHEN** either API returns a different status, contract shape, semantic body or required header from the common expectation
- **THEN** verification fails and identifies the runtime and scenario without replacing the expectation with that runtime's result

#### Scenario: A phase fails
- **WHEN** a required phase fails or cannot run
- **THEN** the overall run is incomplete or failed, owned resources are cleaned up, and unexecuted phases are not recorded as passed

### Requirement: API parity covers lifecycle and authorization
Shared API verification SHALL cover real session authentication, admin/editor/viewer permissions, content creation and full-draft save, stale-revision rejection, publication and idempotent replay, route conflicts, cursor pagination, media upload/reuse and published-media access, build history and safe failure responses, public reads and authenticated build exports including ETag conditional responses. Fixtures SHALL distinguish a published snapshot from a later changed draft and from an unpublished entry. Runtime-generated values SHALL be normalized only through documented field-specific substitutions; differences in content, authorization, ordering, revisions, paths, statuses and error codes SHALL remain observable.

#### Scenario: A draft is changed after publication
- **WHEN** both runtimes save a changed draft and an unpublished entry after an initial publication
- **THEN** public page, collection, path and export reads contain only published values in the public entry shape without a `draft` key, their media dictionaries contain exactly the published media references, and unpublished entries are absent

#### Scenario: Restricted users call privileged endpoints
- **WHEN** an editor attempts publication or user/token administration or a viewer attempts content/media mutation
- **THEN** both runtime APIs deny each operation under the existing authentication and authorization contracts without side effects

#### Scenario: Two writers use the same revision
- **WHEN** independent authenticated writers submit different drafts with the same expected revision
- **THEN** exactly one save commits and the other receives the stable revision conflict without a partial aggregate

### Requirement: Browser scenarios exercise both real backends
Local Playwright verification SHALL run required editorial scenarios against both runtime backends with the corresponding admin application. It SHALL cover administrator sign-in, editing and block ordering, editor draft-save permission without publication, viewer read-only content/media behavior, stale-revision recovery preserving local edits, media upload and reuse, successful publication followed by build failure with truthful UI status, and session expiry. Mocked browser route responses alone SHALL NOT satisfy backend acceptance. Existing accessibility and keyboard acceptance SHALL remain enabled where reused. The opened failed-build explanation SHALL pass WCAG A/AA, including at least 4.5:1 contrast for normal-size explanatory text, in both source and exact-candidate browser checks. Cloudflare provider outcomes SHALL use controlled stubs and SHALL be described as simulation.

#### Scenario: Conflict recovery preserves authoring
- **WHEN** a second session saves before the first session submits its local draft
- **THEN** each runtime's admin reports the conflict, retains the local values and offers explicit recovery

#### Scenario: Session expires during editing
- **WHEN** an authenticated browser session is expired or revoked in the local backend before the next protected action
- **THEN** the next action is rejected, the browser exposes session loss and a sign-in recovery path for Save, Publish and Reload draft errors, preserves explicit confirmation before discarding unsaved authoring, and no unauthorized mutation occurs

#### Scenario: Publication succeeds but its build fails
- **WHEN** a publication commits and the controlled build attempt fails
- **THEN** the admin distinguishes successful publication from failed build, offers the applicable recovery action and does not claim a deployment succeeded

### Requirement: Astro output is compared across runtime exports
Verification SHALL build the same Astro fixture separately from each runtime's actual authenticated export and compare canonical published data, emitted route inventories and media references against common expected results. Canonicalization SHALL preserve content and block ordering and remove only documented runtime-specific origins and generated identities/times. The published-site view SHALL contain no draft-shaped property or editorial metadata. Rendered output SHALL exclude later draft sentinels, unpublished content and build credentials. Exports SHALL use the published public entry shape with a resolved media dictionary, and canonical comparison SHALL include each referenced media item's dimensions and descriptive metadata with its runtime-specific origin removed.

#### Scenario: Equivalent published sites build identically
- **WHEN** the common seeded site is exported from Node and local Worker and built with the same Astro fixture
- **THEN** canonical published values, static route sets and media references match the shared expected output for both builds

#### Scenario: Draft content leaks into output
- **WHEN** either export, loader view or static build exposes a later draft sentinel, an unpublished route or a build credential
- **THEN** verification fails with a sanitized runtime and scenario diagnostic

### Requirement: Evidence distinguishes source tests and candidate acceptance
The verification record written by each run SHALL identify source revision and working-tree state, tool versions, commands, runtime/scenario results, public-contract decision and candidate package/image inventory when artifacts are used. Exact-artifact checks SHALL reference verified checksums and image identities from the final candidate; workspace-only tests SHALL be explicitly identified. Missing or stale candidate artifacts SHALL prevent an exact-artifact success claim. Shipped-behavior changes SHALL require newly reviewed candidate artifacts before final candidate acceptance is claimed. Local simulation SHALL NOT count as real VPS/Cloudflare deployment evidence, stable-release approval, or completion of the security and operations verifications.

#### Scenario: Existing candidate is reused
- **WHEN** candidate identity and checksums match a previously verified prepared inventory and shipped behavior is unchanged
- **THEN** local artifact acceptance can reuse that set while separately recording current-source contract results

#### Scenario: Only source tests are available
- **WHEN** tests pass in the workspace but exact candidate acceptance has not run
- **THEN** the record reports source verification only and leaves candidate acceptance unverified

### Requirement: Cross-runtime delivery covers composites and global navigation
The shared API scenario SHALL, on both runtimes, save through the admin API
and publish a page with a gallery block whose items reference uploaded media
with and without an alt override, and save and publish the `navigation`
global with a navigation block holding a submenu; it SHALL then save a later
navigation draft containing a draft sentinel without publishing it. The
canonical published-site projection SHALL include published globals, with
nested media identifiers replaced by the same documented placeholders as
top-level media. The Astro journey SHALL require, for each runtime, that every
emitted route's header renders the published navigation links and submenu,
that the gallery route renders one figure per item with the effective alt
text and resolved dimensions, and that no output contains the draft sentinel.

#### Scenario: Both runtimes deliver a gallery and navigation
- **WHEN** the common seed publishes a gallery and the navigation global on
  Node and on the local Worker
- **THEN** both canonical projections equal the shared expected output,
  including the global and the gallery's nested media placeholders, and both
  Astro builds render the same navigation and gallery markup

#### Scenario: A later navigation draft stays private
- **WHEN** the navigation global's draft is changed after publication
- **THEN** neither runtime's export, published-site view nor static output
  contains the draft link

### Requirement: Content import runs through the CLI against both runtimes
The local cross-runtime verification SHALL include a content import journey
that runs on Node (migrated SQLite with local S3-compatible storage) and on the
local Worker composition (local D1 and R2), with the starter project
configuration synchronized and real image inspection, storage and rate limits.
The journey SHALL run the built `lace import` command as a separate process
from a project directory holding the same configuration, with the token only in
`LACE_IMPORT_TOKEN` and the runtime's loopback origin in `--url`, and SHALL
judge results by exit code, the command's JSON result and the runtime's admin
and build-export APIs. Import tokens SHALL be issued through the admin REST API
by a signed-in administrator. The package SHALL be the documented sample
package. On each runtime the journey SHALL:

- pass `--validate-only` and then `--dry-run`, after which media, entries,
  draft revisions and build history are unchanged;
- run `--publish` and require every media item stored with its package bytes,
  SHA-256, tags, alt text, caption and focal point; every entry created or
  updated with entry links resolved to `entry:<id>`; every entry published,
  each link target before the entries linking to it; the published export to
  contain the package's published values and media; and the media served
  publicly with the uploaded bytes;
- rerun with the state file and again after deleting it, and require each
  rerun to report every item `unchanged` and to leave media, draft revisions,
  published versions and build history unchanged;
- after an administrator edits an imported draft in the admin API, require a
  rerun to report that entry as `conflict`, exit with code 2 and write
  nothing; require `--overwrite` to restore the package values; and require
  the next rerun to report every item `unchanged`;
- require `--publish` with a token issued without publishing to fail before
  any write, and a revoked token to fail with exit code 6, without the token
  value in standard output or standard error.

After removing runtime-generated identifiers, times and origins, both
runtimes' plans, final drafts and published exports for the imported entries
SHALL be equal.

#### Scenario: First import publishes the sample on both runtimes
- **WHEN** the sample package is imported with `--publish` into a fresh
  Node installation and a fresh local Worker installation
- **THEN** both commands exit 0, both published exports contain the sample's
  entries, links and media, and their canonical forms are equal

#### Scenario: A rerun changes nothing
- **WHEN** the same command is run again, with and without the state file
- **THEN** every item is reported `unchanged`, and the runtime shows no new
  media, no new draft revision, no new publication and no new build request

#### Scenario: An edited draft is protected
- **WHEN** an administrator edits an imported draft and the import is rerun
  without `--overwrite`
- **THEN** the command exits 2 with that entry as `conflict` and the edited
  draft keeps its revision and values

#### Scenario: A credential is refused
- **WHEN** the import runs with a revoked token, or with `--publish` and a
  token issued without publishing
- **THEN** the command fails before any write and its output does not contain
  the token

### Requirement: Scheduled publication runs without an open browser on both runtimes

The same controlled-clock Chromium journey SHALL use real Admin sessions, Node with file-backed SQLite and a local Worker with D1. It SHALL exercise the configured Node poll and Worker minute discovery and Queue consumption, including repeated delivery. It SHALL compare public reads, authenticated exports, schedule receipts, build work and actual Astro HTML against shared expectations. A mocked list or direct processor call SHALL NOT satisfy this proof.

#### Scenario: Another writer finishes a scheduled update
- **WHEN** a publisher schedules an update to a live entry in Admin, closes the tab and a separate editor saves a distinguishable newer draft and closes the editor
- **THEN** a check just before the requested instant leaves the live API, export, public version and rebuilt HTML at their prior values with no new build request
- **AND** after the clock reaches the deadline, server-side delivery without a browser publishes the editor's saved revision once under the original scheduler's authority

#### Scenario: The receipt precedes site delivery
- **WHEN** the appointment has committed, the build has yet to complete and the reader reopens Schedule in a fresh tab
- **THEN** Scheduled omits the entry and Results agrees with the receipt on requested and actual times, revision and target public version
- **AND** another poll or duplicate delivery leaves that receipt, one public version increment and one logical build request intact
- **AND** the successful build uses the runtime's authenticated export and the emitted route contains the later saved value without the superseded draft, private schedule data or credentials

#### Scenario: Readers use both views by keyboard
- **WHEN** a viewer navigates from Library through both populated views and opens an entry on desktop and at 375 CSS pixels
- **THEN** controls have visible focus, all information remains reachable without horizontal page scroll and management is absent
- **AND** audits of both views and the publisher's schedule confirmation in light and dark themes pass WCAG 2.x A and AA on real data

### Requirement: Scheduled delivery failures and follow-up releases are independently observable

The browser proof SHALL verify on each backend that execution failures and cancellation leave public content and build work unchanged. It SHALL distinguish build failure after a successful publication from failure to publish and verify that follow-up scheduling replaces the previous outcome.

#### Scenario: A later draft fails publication validation
- **WHEN** a valid saved draft is scheduled and a subsequent allowed save makes the latest draft unpublishable before execution
- **THEN** Results reports Failed with the invalid draft reason and no earlier revision is substituted
- **AND** correction alone does not retry the failed work

#### Scenario: Publication authority is lost
- **WHEN** another administrator removes the scheduler's publication permission before execution
- **THEN** an authorized reader sees Failed for lost authority and restoring permission does not revive that appointment

#### Scenario: A publisher cancels before delivery
- **WHEN** a publisher cancels the observed appointment in the editor and delivery occurs after its deadline
- **THEN** the entry stays out of Scheduled and Results retains Cancelled with the manual reason and original scheduler

#### Scenario: A build fails and the publisher schedules another release
- **WHEN** a controlled provider fails after CMS publication and the publisher reopens the editor from Results
- **THEN** the receipt remains Published, build evidence reports failure and the prior successful site output is retained
- **AND** scheduling a subsequent saved update replaces that result with one pending appointment without a public change until its own successful execution
