## ADDED Requirements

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

## MODIFIED Requirements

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
