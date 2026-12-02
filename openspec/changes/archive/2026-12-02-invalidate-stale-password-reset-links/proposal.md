## Why

Both security adapters keep an unused reset verifier after a successful self-service password change. Suspending its owner only prevents confirmation while the disabled flag is set, so re-enabling the account can revive the old link.

## What Changes

- Permanently invalidate that account's outstanding reset verifiers when its password change or suspension commits. Keep session choices and existing grant revocation rules.
- Cover public, administrator-issued and initial password links, including existing rows, failed mutations and concurrent confirmation on both runtimes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [password-recovery](../../../specs/password-recovery/spec.md) — define which account events invalidate recovery and how old and fresh links behave.

## Impact

This security correction is independent of roadmap sessions. Both findings concern the same verifier lifecycle. [Architecture §14](../../../../docs/architecture/security.md), [account-self-service](../../../specs/account-self-service/spec.md) and the [administrative disable guard](../../../specs/bootstrap-user-token-abuse-controls/spec.md) govern compatibility. Scope covers the two platform account adapters, shared security contracts and account guidance. No new endpoints, verifier format or schema are required. The user-visible change is that an affected old link receives the existing invalid-reset response and a fresh link can be requested for an enabled account.
