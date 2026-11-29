# operational-cli Specification

## Purpose

Defines the explicit operator commands that prepare a Lace database and first administrator on Node or Cloudflare without exposing credentials or selecting a remote installation by accident.

## Requirements

### Requirement: Commands select an explicit, validated environment
The `lace` CLI SHALL provide `db migrate`, `content sync [--check]`, and `auth bootstrap` for named `node` and `cloudflare` targets. An omitted target SHALL select only a local Node installation. A remote Cloudflare target SHALL require an explicit `--target cloudflare-remote` option and required account, database, and API credentials; local Cloudflare SHALL require `--target cloudflare-local`. Validation errors SHALL identify setting names but SHALL not disclose supplied values. No command SHALL fall back from a failed local target to a remote target.

#### Scenario: Default command is local
- **WHEN** an operator omits `--target` and provides a local SQLite path
- **THEN** the command accesses only that Node database

#### Scenario: Remote settings are incomplete
- **WHEN** an operator selects `cloudflare-remote` without a required credential or database identifier
- **THEN** the command fails before mutation and names only the missing setting

### Requirement: Migration is an explicit deployment command
`lace db migrate` SHALL apply the checked-in forward migrations to the selected database, report installed versions, and be safe to repeat. For a file-backed Node database it SHALL create missing parent directories recursively before opening the selected database, so a fresh generated project's configured nested path requires no manual directory creation. It SHALL preserve existing directories, files and stored application data. The `:memory:` target SHALL skip directory preparation. A directory creation failure SHALL fail the command without opening or mutating the selected database, using the existing nonzero operation exit code and sanitized error contract, including one result object in JSON mode. It SHALL not infer a production target from local defaults. The API SHALL not run migrations during startup.

Before applying anything, the command SHALL read the selected database's migration ledger (the Node SQLite ledger, or `d1_migrations` through the resolved local or remote D1 access) and SHALL refuse a database whose ledger records a migration that is not checked in, because an engine older than the baseline created it. The refusal SHALL use the code `SCHEMA_UNSUPPORTED` with exit code 5 and the sanitized error contract, SHALL tell the operator to recreate the database, exporting content first when it must be kept, and SHALL NOT apply a migration or change the database. A missing ledger SHALL count as a fresh database. For remote D1 the missing ledger SHALL be recognized from the provider's error body for the ledger query whether the provider answers with a successful or an unsuccessful HTTP status (other than an authorization rejection); recognition SHALL inspect only that signature and SHALL NOT surface provider text.

#### Scenario: Fresh installation
- **WHEN** migration runs against a fresh selected database
- **THEN** all checked-in migrations are installed and a repeat run reports them without reapplying them

#### Scenario: Fresh remote D1 reported as a failed query
- **WHEN** `lace db migrate --target cloudflare-remote` reads the ledger of a new D1 database and Cloudflare answers HTTP 400 with a `no such table: d1_migrations` error
- **THEN** the command treats the database as fresh, runs the project's Wrangler migration for the remote target and reports the installed versions instead of an unavailable-D1 failure

#### Scenario: Generated project's first migration
- **WHEN** an installed generated Node consumer runs `pnpm db:migrate` for its configured `./.lace/data/lace.sqlite` path before `.lace/data` exists
- **THEN** the command creates the missing parents and reports installed migration versions without requiring an operator to run `mkdir`

#### Scenario: Existing content survives repeat migration
- **WHEN** the packaged CLI repeats migration against an existing populated SQLite database
- **THEN** installed versions and stored application data remain unchanged

#### Scenario: Directory preparation fails in automation
- **WHEN** the packaged CLI cannot create a parent directory and `--json` is selected
- **THEN** it exits with the existing operation failure code, writes one sanitized error object to stdout and creates no database at the selected path

#### Scenario: Database from an older engine
- **WHEN** `lace db migrate` selects a Node, local D1 or remote D1 database whose ledger records migrations that are not checked in
- **THEN** it fails with `SCHEMA_UNSUPPORTED` and exit 5, advises recreating the database, applies no migration, and leaves the database unchanged

### Requirement: Sync uses the accepted guarded synchronization policy
`lace content sync` SHALL use the existing application synchronization planner and guarded apply operation for Node and Cloudflare, with the block registry of the project configuration. `--check` SHALL never write; it SHALL return success only when the stored identities and structure baselines match the normalized configuration, and SHALL return a distinct nonzero exit code when changes are pending or invalid. A normal sync SHALL report operations, structural change classes, affected draft and published counts and planned writes, including planned block migrations, and SHALL refuse incompatible changes, including failing or invalid block migrations, without writing. After a successful apply it SHALL report the number of migrated drafts, published snapshots and blocks. A sync that stops as stale during block migration SHALL fail with a message to rerun it, and a rerun SHALL complete the remaining work.

#### Scenario: CI check finds a pending change
- **WHEN** `content sync --check` sees a valid pending plan
- **THEN** it reports the plan, exits with the pending-change code, and leaves persistent state unchanged

#### Scenario: Incompatible change
- **WHEN** a model change is incompatible with stored entries
- **THEN** sync reports the affected model and leaves the database unchanged

#### Scenario: First check after upgrade reports pending baselines
- **WHEN** `content sync --check` runs against an installation whose models have no structure baseline
- **THEN** it lists one `record-baseline` operation per model, exits with the pending-change code, and a following `content sync` records the baselines without requesting a build

#### Scenario: Block migration is applied and reported
- **WHEN** `content sync` runs with a configuration whose block moves from version 1 to version 3 with valid migrations
- **THEN** it reports the planned migration, applies it, prints the migrated draft, published and block counts, and exits successfully

#### Scenario: Throwing migration blocks sync
- **WHEN** a declared block migration throws for a stored block
- **THEN** `content sync` reports `BLOCK_MIGRATION_FAILED` with the entry and block key, exits with the operation failure code, and leaves the database unchanged

### Requirement: Bootstrap reveals one setup token safely
`lace auth bootstrap` SHALL use the selected target's existing setup service to mint a bounded one-time setup token while setup is incomplete. It SHALL emit the plaintext token only in the successful command response, never in an error or log, and SHALL refuse to mint after setup completes. It SHALL work non-interactively in CI.

#### Scenario: Initial setup
- **WHEN** a migrated installation has not completed setup
- **THEN** bootstrap prints one setup token and its expiry for the setup-admin flow

#### Scenario: Setup complete
- **WHEN** setup has completed
- **THEN** bootstrap returns a nonzero status and prints no credential

### Requirement: Operator output is deterministic and parseable
Every command SHALL support `--json` with one JSON result or error object on stdout, stable symbolic error codes and stable process exit codes. Human output SHALL be actionable. Non-interactive execution SHALL never prompt and SHALL fail closed if required target selection or configuration is absent.

#### Scenario: Automation receives a validation error
- **WHEN** a CI job invokes a command with invalid settings and `--json`
- **THEN** stdout contains one parseable error object with a stable code, stderr contains no secret, and the process exits nonzero

### Requirement: Operational failures explain safe recovery
Unsuccessful migration, synchronization, bootstrap and upgrade CLI responses SHALL retain their existing symbolic codes, process exit codes and result/report fields and add nonempty top-level string fields `operation`, `reason` and `nextAction` in JSON mode. `operation` SHALL identify the recognized command or `cli` for unrecognized commands, without echoing arguments. Human output SHALL display the same operation, concrete known cause and recovery action. JSON SHALL remain one object on stdout with no secret-bearing stderr. Success responses SHALL retain their existing shape, including the single intentional bootstrap token reveal.

Known failures SHALL distinguish denied filesystem access, unusable path shape, database locks, missing/outdated schema, invalid target/configuration, pending/blocked sync, completed setup and upgrade input/conflict/busy/recovery failures where trusted evidence exists. Unknown errors SHALL use fixed sanitized fallback text, never arbitrary exception messages, stacks, environment values, subprocess output, passwords or tokens. Recovery SHALL be advice only: target selection, sync atomicity, bootstrap guards and upgrade preservation/recovery semantics SHALL remain unchanged.

D1 unavailability advice SHALL match the selected target: `cloudflare-local` SHALL point to the persisted local state (`LACE_CLOUDFLARE_PERSIST_TO`), and `cloudflare-remote` SHALL point to Cloudflare connectivity and the selected account and database without mentioning local persisted state. A remote D1 query rejected with a client-error status other than 401, 403 or 429 SHALL be reported as an unsuccessful provider response rather than as unavailability.

#### Scenario: Filesystem failure in either output mode
- **WHEN** migration cannot access its database because of denied permissions or an unusable parent path
- **THEN** it retains OPERATION_FAILED and exit 6, identifies db migrate, explains the cause and advises correcting access or the configured path without revealing that path or creating a database

#### Scenario: Missing or outdated schema
- **WHEN** sync or bootstrap runs against a missing database or an incomplete migration ledger
- **THEN** it retains SCHEMA_OUTDATED and exit 5 and recommends the explicit migration command for the selected target

#### Scenario: Cloudflare infrastructure failure
- **WHEN** a D1 schema check fails because of a network failure or rejected authorization
- **THEN** it reports sanitized infrastructure/authorization guidance with OPERATION_FAILED and exit 6 instead of claiming that migrations are missing

#### Scenario: Remote D1 advice names the remote target
- **WHEN** a `cloudflare-remote` command fails because Cloudflare D1 is unreachable or answers with a server error or throttling (429)
- **THEN** it retains OPERATION_FAILED and exit 6 and advises checking Cloudflare connectivity and the selected account and database, without mentioning `LACE_CLOUDFLARE_PERSIST_TO` or echoing the provider body

#### Scenario: Invalid target or configuration
- **WHEN** an operator supplies an unsupported target, missing settings or invalid project configuration
- **THEN** human and JSON output identify the operation and corrective argument/setting/configuration action, preserving usage/config codes without supplied values

#### Scenario: Sync cannot be applied
- **WHEN** sync is blocked or check detects pending changes
- **THEN** it preserves the plan, code and exit status and advises reviewing compatible configuration before explicitly applying, with no partial writes

#### Scenario: Bootstrap has completed
- **WHEN** either Node or D1 refuses bootstrap after setup completion
- **THEN** the CLI retains OPERATION_FAILED and exit 6, explains completed setup and advises signing in with the existing administrator, without minting or revealing another token

#### Scenario: Upgrade conflict or interrupted operation
- **WHEN** upgrade review/apply reports conflicts, a busy lock or pending recovery
- **THEN** the existing conflict/recovery information and code remain available with guidance to review conflicts, verify the owner or resume the recorded direction without overwriting user edits

#### Scenario: Unknown failure contains credentials
- **WHEN** an unrecognized exception or failed subprocess includes a sentinel password/token in its message or output
- **THEN** both output modes contain only the sanitized fallback or trusted diagnostic, with no sentinel, stack or raw subprocess output

### Requirement: Local environment preparation creates protected credentials explicitly
The CLI SHALL provide `lace env prepare [--target cloudflare-local] [--json]` in the current project root, without requiring an existing `.env`, target credentials, runtime services or database access. It SHALL reject `--target node`, `--target cloudflare-remote`, `--check` and extra arguments using USAGE and exit 3. Without a target it SHALL read a regular non-symlink `.env.example`, require exactly one single-line assignment for each of the four generated credential names and `LACE_BUILD_TOKEN`, preserve every other template byte, and never execute template contents or copy credentials from process environment. With `--target cloudflare-local` it SHALL instead read a regular non-symlink `worker/.dev.vars.example`, require exactly one single-line `LACE_AUTH_SECRET` assignment, preserve every other template byte, and publish `worker/.dev.vars`. Missing or invalid templates SHALL return CONFIG and exit 4. It SHALL generate independent cryptographically random values: at least 256 bits for `LACE_AUTH_SECRET`, `LACE_MINIO_ROOT_SECRET` and `LACE_BUILDER_SECRET`, and at least 112 bits in a 20-character alphanumeric `LACE_MINIO_ROOT_ACCESS_KEY`. `LACE_BUILD_TOKEN` SHALL be empty until issued in Settings.

#### Scenario: Preparation before configuration exists
- **WHEN** a fresh consumer runs preparation with no `.env` or database settings
- **THEN** it creates service-compatible credentials, leaves the build token empty and preserves URLs, images, ports, database path, comments and other settings

#### Scenario: Template cannot be safely used
- **WHEN** `.env.example` is missing, a symlink, not regular, or lacks unique single-line controlled assignments
- **THEN** preparation fails with sanitized template recovery guidance and creates no `.env`

#### Scenario: Preparation cannot select remote infrastructure
- **WHEN** an operator supplies `--target cloudflare-remote`, `--target node`, `--check` or extra positional arguments
- **THEN** preparation returns USAGE without modifying local or remote state

#### Scenario: Local Worker variables
- **WHEN** a Cloudflare consumer runs `lace env prepare --target cloudflare-local` without `worker/.dev.vars`
- **THEN** it creates `worker/.dev.vars` with a fresh auth secret and the example's development settings, makes no network request and leaves `.env` untouched

### Requirement: Environment publication preserves existing files and exposes no partial credentials
Preparation SHALL publish only a fully written destination — `.env`, or `worker/.dev.vars` for `cloudflare-local` — with owner-only permissions (`0600` on POSIX), without replacing an existing file, directory or symlink. Concurrent creators SHALL have exactly one successful publication. Existing destinations SHALL return OPERATION_FAILED and exit 6 with recovery advice to retain/edit the existing file, without reading or exposing its contents. Write/publication failures SHALL leave no partial destination and SHALL clean temporary output during normal error handling. A process killed before publication SHALL leave no destination; any private staging remnants SHALL be documented. Outputs SHALL print no credentials or template values. Success SHALL use ENV_PREPARED and exit 0; JSON SHALL be one result object on stdout. Failures SHALL retain the accepted operation/reason/nextAction diagnostics with `operation` equal to `env prepare`.

#### Scenario: Repeated preparation preserves operator edits
- **WHEN** preparation runs with an existing destination, including an empty file or symlink
- **THEN** the destination and any linked file remain unchanged and the command reports safe recovery without revealing their contents

#### Scenario: Two processes prepare concurrently
- **WHEN** two preparations race to create the same destination
- **THEN** one succeeds, the other refuses overwrite, and the destination contains one complete set of credentials with owner-only permissions

#### Scenario: Failure before publication
- **WHEN** writing, syncing or publishing staged output fails
- **THEN** no partially written destination is visible, temporary files are cleaned during normal error handling, and sanitized output contains no credential or raw exception text

### Requirement: Cloudflare migration runs the project's installed Wrangler
For `cloudflare-local` and `cloudflare-remote` migration the CLI SHALL run the Wrangler executable installed in the nearest `node_modules/.bin` found from the configured Wrangler file's directory upward, with that configuration file, so a configuration in a subdirectory of the project uses the project's pinned Wrangler. When no installed Wrangler is found it SHALL fail with CONFIG before running any migration, naming the missing tool without exposing settings values.

#### Scenario: Configuration in a project subdirectory
- **WHEN** `LACE_WRANGLER_CONFIG` names `worker/wrangler.jsonc` and Wrangler is installed in the project root
- **THEN** local migration runs the root's Wrangler with that configuration and its migrations directory

#### Scenario: Wrangler not installed
- **WHEN** no `node_modules/.bin/wrangler` exists at or above the configuration's directory
- **THEN** migration fails with CONFIG naming Wrangler and applies nothing

### Requirement: Explicit remote credentials reach both D1 transports
Remote migration, synchronization and bootstrap SHALL use the same resolved account, database and token from process settings or the explicitly selected operator file. Remote migration's installed Wrangler child SHALL receive the resolved account and API token explicitly so implicit dotenv loading cannot substitute a different token for that operation. Token values SHALL NOT be placed in arguments, stdout, stderr or diagnostics. File resolution and target validation SHALL finish before provider writes; migration ordering, sync atomicity, bootstrap guards, error codes and the single successful bootstrap token reveal SHALL remain unchanged. Local/Node operations SHALL NOT load a remote operator file or gain remote credentials as a side effect. The parent process environment SHALL remain unchanged.

#### Scenario: Private-file remote migration
- **WHEN** a remote migration uses a private-file D1 token and root dotenv contains a different token
- **THEN** both Wrangler migration and the subsequent D1 ledger read use the explicitly resolved token and account without exposing them

#### Scenario: Sync and bootstrap use the selected target
- **WHEN** either command selects the same operator file
- **THEN** D1 requests use that file's account/database/token with existing atomicity and setup guards

#### Scenario: Local migration
- **WHEN** local migration runs without the remote option
- **THEN** local persistence and credential behavior remain unchanged and no remote account is selected

### Requirement: Host SQLite commands refuse live Compose database consumers
In a project with a generated or recognized Compose deployment, before opening a file-backed Node database, host migration, configuration synchronization including check mode, and bootstrap SHALL detect running local Compose database consumers by resolving each container's configured LACE_DATABASE_PATH through its bind mounts to the host storage. A source-only mount whose service has no database configuration SHALL NOT block maintenance merely because the source tree contains the host database directory. A matching live API or dispatcher SHALL cause refusal before any database handle opens, including read-only or schema checks. Detection SHALL compare resolved database locations rather than only a project or service name. A running API or dispatcher whose database location cannot be established SHALL cause a conservative inspection failure. Commands inside the selected deployment container SHALL remain usable for explicit maintenance. Memory databases and Cloudflare targets SHALL remain outside this guard. Node-only projects without a Compose deployment SHALL retain ordinary operation without requiring Docker.

Where Compose safety inspection is required, unavailable or inconclusive inspection SHALL fail closed with fixed sanitized guidance. Refusal SHALL preserve the existing OPERATION_FAILED/exit-6 contract and operation, reason and nextAction fields, emit one object in JSON mode, disclose no Docker environment or secrets, and advise stopping the matching services and retrying. The guard SHALL NOT stop services automatically or claim cross-host locking.

#### Scenario: Bootstrap would open an active Compose database
- **WHEN** a host bootstrap command selects a database mounted by a running Compose API
- **THEN** it refuses before opening SQLite or creating a token and names the safe maintenance action

#### Scenario: Services have been stopped
- **WHEN** inspection proves no running matching consumer and the operator runs migration, sync or bootstrap
- **THEN** the original command semantics and output remain available

#### Scenario: Another installation runs
- **WHEN** another Compose project uses a different resolved storage directory
- **THEN** its running services do not block the selected installation

#### Scenario: Builder mounts source without opening SQLite
- **WHEN** api and dispatcher are stopped and the builder retains its source-only mount containing the project's .lace/data directory
- **THEN** that mount alone does not block host migration, sync or bootstrap

#### Scenario: Safety cannot be established
- **WHEN** required container inspection fails or produces unusable results
- **THEN** the command returns a sanitized nonzero result without opening the database

### Requirement: Cloudflare runtime dependency is optional for Node operations
The installed CLI SHALL run Node-target operator commands without Miniflare being installed or loaded. Miniflare SHALL be an optional peer of the CLI. Cloudflare-target `db migrate`, `content sync`, and `auth bootstrap` without that peer SHALL fail before database mutation with a sanitized actionable message naming Miniflare and explaining how to install a compatible version, using the existing nonzero operation error and JSON result contract. Other module-loading errors SHALL NOT be misreported as a missing Miniflare installation. Generated Cloudflare projects SHALL provide a compatible Miniflare dependency for these commands. Existing doctor output and all other successful operator behavior SHALL remain unchanged.

#### Scenario: Node migration without Cloudflare runtime
- **WHEN** the installed CLI runs `lace db migrate --target node` on a fresh SQLite path and Miniflare cannot be resolved or loaded
- **THEN** migration succeeds and reports its installed versions without loading Miniflare

#### Scenario: Missing peer for a Cloudflare target
- **WHEN** an operator runs `db migrate`, `content sync` or `auth bootstrap` for either Cloudflare target with valid settings and Miniflare is absent
- **THEN** the command exits before database mutation with a sanitized installation instruction and, in JSON mode, exactly one error result

#### Scenario: Generated Cloudflare installation
- **WHEN** a generated Cloudflare project installs its declared dependencies and runs its local Cloudflare operator command
- **THEN** its compatible Miniflare peer resolves and the command can use local D1

#### Scenario: Unrelated dependency failure
- **WHEN** loading a Cloudflare dependency fails for a reason other than Miniflare itself being absent
- **THEN** the CLI does not claim that Miniflare is missing or expose credentials

#### Scenario: Doctor remains stable
- **WHEN** an operator runs `lace doctor` with the same environment before and after this change
- **THEN** the report and exit status are unchanged

### Requirement: Backup and restore select explicit resources

The CLI SHALL expose `lace backup create --target <target> --output <directory> --quiesced [--operator-env <path>] [--json]` and `lace backup restore <directory> --target <target> [--operator-env <path>] [--apply --confirm-target <fingerprint>] [--json]`. Both SHALL require an explicit target of `node` or `cloudflare-remote`. Node SHALL use the selected file-backed SQLite database and configured private S3 bucket. Remote Cloudflare SHALL require an explicit private operator file, a verified account and `DB` binding, and the `MEDIA` bucket of the selected Wrangler configuration. The R2 credentials SHALL be selected separately from the D1 API token. Missing or ambiguous resources, duplicate or invalid arguments, and mismatched bindings SHALL fail before a backup or restore writes data.

#### Scenario: Target selection fails safely

- **WHEN** an operator omits the target, selects `cloudflare-local`, uses a remote-only option on Node or supplies a D1 ID that differs from the selected config
- **THEN** the command reports the setting to correct and leaves the database, object store and backup output untouched

#### Scenario: Managed VPS storage stays private

- **WHEN** a generated production Compose project uses the bundled SILO storage with its default private networking
- **THEN** the documented one-shot Compose invocation can capture and restore with the writers stopped and the storage service available without publishing an extra host port

### Requirement: Backup captures a coordinated recovery point

Create SHALL require explicit operator confirmation that all database and media writers are paused and in-flight work has settled. Its result SHALL record the capture interval and the operator-attested consistency basis. It SHALL capture the full SQLite database through a WAL-safe backup or a full remote D1 schema and data export. It SHALL copy original objects from the selected media bucket with their keys, bytes and supported object metadata, and SHALL verify that each active media record has its matching original, comparing stored lengths and known checksums. Generated thumbnail objects MAY be omitted. The capture SHALL leave source data unchanged. If capture or verification fails, the command SHALL publish no completed backup.

#### Scenario: Capture includes complete application data

- **WHEN** an operator captures a paused installation with draft and published content, users, pending work and media spanning more than one object listing page
- **THEN** the backup contains the database state and original media from that maintenance window, including committed SQLite WAL data when applicable

#### Scenario: Maintenance is unconfirmed or an original is missing

- **WHEN** the operator omits `--quiesced`, or a required original is missing, truncated or differs from the database checksum
- **THEN** the command exits nonzero and produces no completed backup

### Requirement: Completed backup directories are private and verifiable

The output SHALL be a new, private directory. A versioned manifest SHALL identify the source resources and target kind, compatible Lace release, installed migration ledger, capture interval, database format, and database and object lengths and SHA-256 checksums. It SHALL include the object keys and the metadata needed to restore delivery. An existing output path SHALL be left intact. The manifest SHALL mark completion only after payload verification. Archives SHALL exclude environment files, provider and deployment secrets, and project sources. The operator SHALL be told to retain compatible source, configuration, lockfiles and credentials separately and to treat the backup as sensitive application data.

#### Scenario: Two captures select one output

- **WHEN** two processes try to create the same backup directory, or a previous capture ended before manifest publication
- **THEN** only one process can own the output, existing files are preserved, and a partial directory is rejected by restore

### Requirement: Restore defaults to a read-only plan

Restore SHALL validate the backup format and integrity and inspect the target without modifying it. The plan SHALL report the backup identity, the concrete destination database and bucket, the selected release and the checks performed. It SHALL provide a confirmation fingerprint bound to the verified backup and destination identities. Apply SHALL require both `--apply` and the matching `--confirm-target` and repeat the integrity, compatibility, target identity and emptiness checks before its first data write. Restore SHALL require a compatible release and the same target kind as the archive. The SQLite destination and its sidecars SHALL be absent. A D1 destination SHALL be separate from the source and empty of application schema and data. The media bucket SHALL be separate from the source and empty. The operator SHALL keep the destination offline and under exclusive control through the restore.

#### Scenario: A correct preview performs no writes

- **WHEN** an operator selects a valid archive and a fresh offline installation and invokes restore without apply
- **THEN** the command reports the exact destination and confirmation fingerprint without database, bucket or project writes

#### Scenario: A destination or payload changes before apply

- **WHEN** the destination changes after preview, the destination is the source or populated, the backup is corrupt or incompatible, or confirmation is absent or mismatched
- **THEN** the command exits nonzero before writing to the destination

### Requirement: Applied restore verifies both stores and reports safe recovery

Apply SHALL restore original media under their recorded keys and metadata, and restore the full database without applying migrations or starting the installation. It SHALL verify the restored database state against the recorded migration ledger and media catalog, and read back the restored objects to verify bytes and delivery metadata. It SHALL prevent concurrent applies using the same destination database or bucket in the same operator workspace. Success SHALL indicate that data was restored and verified, and identify the remaining sign-in, media and site build checks before cutover. If a failure occurs after destination writes begin, the command SHALL exit nonzero, identify the affected store and phase, and direct the operator to keep the target offline and use fresh empty resources for retry. It SHALL preserve the backup, source and unrelated resources and SHALL leave partial resources available for operator inspection.

#### Scenario: Apply restores an isolated installation

- **WHEN** an operator applies a verified backup to a fresh configured database and bucket
- **THEN** data and original media are restored and verified, and the operator can boot the matching installation, sign in, read draft and published content, load the original media and rebuild the site if one is configured

#### Scenario: Apply overlaps or fails after a partial transfer

- **WHEN** a second apply in the same operator workspace selects an already locked destination, or upload, import or readback fails after writes begin
- **THEN** the overlapping apply makes no writes and any partially restored target is reported as incomplete with recovery guidance

### Requirement: Backup and restore output is actionable and secret-free

Both commands SHALL support the existing operator exit status and JSON conventions. Each JSON invocation SHALL emit one result object with a stable operation and code. Successful results SHALL identify the phase as created, planned or restored. Failures SHALL identify the failed phase, a stable reason and a corrective next action. Human and JSON diagnostics SHALL exclude credentials, SQL contents, signed URLs and raw upstream diagnostics. A completed capture SHALL identify the backup and the successful capture checks separately from any later restore result.

#### Scenario: A provider error contains private data

- **WHEN** SQLite, Wrangler or the object provider returns an error containing sensitive data
- **THEN** the command emits one sanitized result in the selected format, a nonzero exit status and the appropriate next action

### Requirement: The managed runner delegates capture to the matching backup CLI

The operator SHALL be able to run `lace backup runner --config <file>`
outside the serving runtime, with a private configuration for one
installation. It SHALL fix the target, identity, archive root and runner
credentials independently of browser input. Operator opt-in SHALL authorize
the fixed capture invocation after the adapter proves that the selected
database and media writers are paused and in-flight writes have settled.
The runner SHALL invoke the matching release's existing capture pipeline
only after that proof. On Compose it SHALL supply `--quiesced` to the
existing create command. It SHALL use a new private
destination under the configured root for each attempt and record capture
success only after the CLI reports a verified completed backup at that
destination.

The runner SHALL use durable, single-owner execution and bounded
preflight, drain and capture. After success, failure or restart, it SHALL
attempt to resume the installation once capture termination is confirmed.
It SHALL preserve completed backups and incomplete directories for
operator inspection. If safe automatic resumption cannot be established,
the runner SHALL record the condition, keep the maintenance state
recoverable and provide a documented operator recovery path rather than
starting another capture. The manual create and restore commands SHALL
retain their existing behavior.

#### Scenario: The runner verifies and reports a managed capture

- **WHEN** the runner claims an accepted job, verifies the release and source
  and establishes the maintenance window
- **THEN** the existing CLI produces a private verified backup that can be
  planned and restored by the same CLI contract

#### Scenario: Preflight or capture is interrupted

- **WHEN** source selection disagrees, writers do not drain, or the runner
  stops while capture is in flight
- **THEN** recovery reconciles ownership and capture termination, preserves
  existing output, records the confirmed outcome and never declares an
  unverified capture successful

### Requirement: The managed D1 export has a private recovery journal

Managed remote capture SHALL use the D1 Export API and the existing
archive pipeline. Before the initial request, further polling and
download, respectively, it SHALL persist the start intent, provider
bookmark and explicit terminal outcome in an owner-only journal bound to
the backup run, claim generation and selected database. Status, logs
and archives SHALL exclude the bookmark, provider credentials and signed
download URL. The journal SHALL exclude credentials and signed download URLs.

Recovery SHALL poll a known export using its recorded bookmark. If the
initial response was lost or D1 does not confirm termination, recovery
SHALL preserve the unresolved state and require operator verification
before reopening writes. It SHALL never issue a second initial export
request for the same run. A terminal provider result SHALL remain distinct
from successful download, archive verification and service recovery.

#### Scenario: Export fails after D1 supplied a bookmark

- **WHEN** the runner restarts with a matching saved bookmark and an export
  that may still be running
- **THEN** recovery polls that export and uses the confirmed provider outcome
  to decide whether resumption is safe without retrying capture

#### Scenario: Initial export acknowledgement is lost

- **WHEN** the export request might have reached D1 but the runner has
  no stored bookmark or terminal result
- **THEN** recovery preserves the maintenance fence for operator verification,
  reports the unresolved state and starts no second export
