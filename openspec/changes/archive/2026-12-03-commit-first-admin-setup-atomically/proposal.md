## Why

Both setup adapters commit a usable administrator credential before the installation singleton records the winner. Two valid setup tokens can each reach account creation while only one request can finish installation setup.

## What Changes

- Commit the winning account, Better Auth credential, installation completion and consumption of outstanding setup tokens as one database operation on Node and Cloudflare.
- Preserve the one-hour token, normalized-email claim, interrupted-setup retry and closed setup endpoint. Verify overlapping requests across independent runtime instances.
- Define upgrade handling for incomplete legacy claims and already completed installations.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [bootstrap-user-token-abuse-controls](../../../specs/bootstrap-user-token-abuse-controls/spec.md) — give first-admin setup a single installation-wide commit point.

## Impact

An independent security correction outside the extensibility roadmap, governed by [architecture §14](../../../../docs/architecture/security.md), [ADR 0002](../../../../docs/adr/0002-d1-batches-and-node-transactions.md) and [browser-first-admin-setup](../../../specs/browser-first-admin-setup/spec.md). Scope covers Node and Cloudflare security persistence, shared contract coverage and operator recovery guidance. Retain the current bootstrap CLI, HTTP and browser flows. Identifying unauthorized administrators on installations that completed setup on an older release requires operator knowledge. This change does not automatically alter existing administrators.
