## Why

The EX8A CLI can capture and verify the database and original media. A site
administrator needs a way to request that same capture from Settings and
check how the last attempt ended after the maintenance window.

## What Changes

- **Proposed Step EX8, Session EX8B — Admin backup creation.** Build on the
  archived [EX8A CLI](../2026-11-25-ex08a-backup-restore-cli/proposal.md).
  This proposal covers both managed production Node/Compose and remote
  Cloudflare Workers with D1/R2. The operator opts in per installation.
- Add **Settings → Backups** with **Create backup**, confirmation that the
  CMS will be temporarily unavailable, and the latest run's status, timestamps
  and actionable failure summary. The API uses the existing
  `settings:manage` browser-session boundary.
- Run a single durable job outside the serving runtime. Each adapter
  verifies that its database and media writers are paused before invoking
  the matching EX8A capture pipeline. The managed Cloudflare path polls
  D1 directly and persists export state in a private runner journal.
  Resume service after capture termination is confirmed. Keep the archive
  in private storage selected by the operator.
- Restore remains a CLI operation. Scheduled backups, archive browsing or
  download, retention, local development targets and provisioning are
  outside this session. The manual create command remains available.

## Capabilities

### New Capabilities

- `admin-backup` — Authenticated backup requests, single-run coordination
  and a durable latest-run status.

### Modified Capabilities

- `admin-users-and-settings` — The Settings backup section, confirmation
  dialog and status feedback.
- `operational-cli` — An operator-managed runner that uses the existing
  capture command and archive format.
- `vps-composition` — Safe pause and resumption of the managed Compose
  installation.
- `cloudflare-worker-composition` — An opt-in maintenance barrier across
  Worker invocations and an isolated runner control path.

## Impact

- Adds shared REST contracts, Settings UI, Node and Worker adapters, runner
  packaging and generated operations instructions. The application database
  schema and EX8A archive format stay compatible. Cloudflare opt-in requires
  a Durable Object binding and its deployment configuration.
- Follows [architecture §§5 and 21](../../../../docs/architecture/deployment.md),
  [§12](../../../../docs/architecture/api.md), [§14](../../../../docs/architecture/security.md),
  [§§15–16](../../../../docs/architecture/runtimes.md) and
  [§17](../../../../docs/architecture/admin.md). Apply records EX8A and EX8B in
  the [roadmap](../../../../docs/extensibility-roadmap.md) and updates the
  architecture with the maintenance and authorization boundaries before code.
- Depends on [EX8A's capture and restore contract](../../../specs/operational-cli/spec.md).
  Verify the packaged Compose and Worker paths, then run an owner-operated
  staging round trip on disposable real D1/R2 before qualifying Cloudflare
  production use.
