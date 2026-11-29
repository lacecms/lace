## Why

Lace documents coordinated database and media recovery on VPS and Cloudflare. Operators currently have to select the resources, run each tool, and verify the result themselves. Two CLI commands can make that workflow repeatable and provide a consistent way to recover into a fresh deployment.

## What Changes

- **Proposed Step EX8, Session EX8A — Manual backup and restore CLI.** One session for capture and recovery. They share one versioned backup format and a round-trip acceptance gate. This proposal defines the session without assigning it a delivery order.
- Add `lace backup create` for Node/SQLite with private S3-compatible media storage (including managed SILO on a VPS) and Cloudflare remote D1/R2. Capture the database and original media while the operator holds a verified maintenance window. Save a private local directory with a manifest, checksums, and the release and migration information needed for recovery.
- Add `lace backup restore` on both targets. The default invocation previews the destination. An explicitly confirmed apply writes the database and media into separate, empty resources and verifies what was restored.
- Document the operator's part of the workflow. Retain matching project source, configuration, lockfiles and secrets separately, then start and verify the restored installation before switching traffic.
- Scheduling, retention management, Admin controls, storage provisioning, live or cross-runtime restore, and automatic traffic cutover are outside this session.

## Capabilities

### New Capabilities

### Modified Capabilities

- `operational-cli` — Add the backup format, capture and restore commands, explicit target selection and recovery diagnostics.

## Impact

- Extends the existing operator tooling, managed VPS image entry points, generated operations guide and public CLI reference. Adds no engine migration or HTTP interface.
- Reuses the credential and target rules from [Cloudflare operator credentials](../../../specs/cloudflare-operator-credentials/spec.md), the private storage boundary from [VPS composition](../../../specs/vps-composition/spec.md), and the coordinated recovery rules from [local operations verification](../../../specs/local-operations-verification/spec.md).
- Follows [architecture §§5 and 21](../../../../docs/architecture/deployment.md), [§14](../../../../docs/architecture/security.md), [§§15–16](../../../../docs/architecture/runtimes.md) and [§22](../../../../docs/architecture/distribution.md). Verification depends on SQLite/SILO fixtures, the project-pinned Wrangler toolchain and an operator-run remote D1/R2 staging round trip for the release candidate.
