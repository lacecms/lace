## Context

The Node and D1 account adapters already write Better Auth-compatible user and credential rows directly and call its password hasher. Today a token-specific claim, creation of a usable credential, and singleton completion are separate durable operations. `packages/test-utils/src/security-contract/setup.ts` also models older installations interrupted after account creation. The setup-token mint path ensures the singleton exists and permits multiple valid tokens while setup is incomplete.

## Goals / Non-Goals

Make newly created administrator credentials visible only after a successful installation-wide decision. Preserve existing token issuance, retry, password hashing, browser recovery and attribution triggers. Existing administrators can be legitimate even when they are not the recorded setup owner.

## Decisions

1. Retain the atomic token claim bound to the digest of the normalized email. Use cheap token checks before the expensive password hash. Prepare the ID and Better Auth-compatible hash outside the final database write. A durable claim alone grants no sign-in authority. At final admission recheck token ownership, consumption and expiry with a fresh clock, and require the incomplete installation singleton. A token-level claim alone cannot serialize different tokens.
2. In one SQLite write transaction or one D1 atomic batch, admit a single operation using the installation predicate, create the user and credential for that operation, record the same user as owner and consume outstanding tokens. Use the existing operation-unique mutation guard pattern for D1. Gate every consequential statement on that admission, including token consumption, and clear the guard in the batch. Ensure every admitted statement has its required row or abort the transaction. A zero-row conditional update by itself does not roll back earlier writes. Let attribution triggers participate in the same commit. A duplicate request must never update a previously established password.
3. The old implementation could leave a usable admin on an incomplete installation. Under the same guarded write, allow resumption of a single unambiguous enabled admin with its established credential and a matching **previously persisted** token/email claim. Distinguish a pre-existing claim from one first made by this request. Do not let a newly claimed different token adopt an existing user by email alone. If a legacy account already exists, prevent other contenders from creating a second administrator. Reject ambiguous legacy state without deleting, changing roles, or resetting credentials; provide operator recovery guidance. Retain the existing public response without disclosing account state.
4. Preserve the existing setup route, validation, rate limit, success DTO and anonymous state read. On a lost response the browser already checks persisted state. Hashing or persistence failure can leave a claim for retry, but no new usable credential. An in-process lock would not cover other Node connections or Worker isolates. Compensating deletion would allow sign-in between commits.

When a legacy account already exists, reject a new claim at the initial claim write. Otherwise the caller could first persist an unrelated claim and then present it as a previously persisted claim on retry. Inspect legacy account and claim state within the same database operation. Multiple plausible legacy owners or competing legacy claims for an existing administrator require owner review.

## Risks / Trade-offs

A historical installation may already contain an extra administrator. Account rows on a completed installation do not establish which later administrators were intended. Document how the owner can compare the setup owner and administrator roster with their records and use existing account/session controls. Never infer authorization from creation timestamps or automatically delete administrators.

## Migration Plan

Use existing installation, token, user, account and mutation-guard tables. Quiesce older setup writers when updating a still-incomplete installation. Completed installations keep their owner and accounts. Cover claim-only installations, the existing interrupted-account fixture and a completed installation with legitimate additional admins. If incomplete state contains conflicting existing accounts or only an expired token for a partially created legacy account, fail closed and direct the operator to recover from a known-good pre-setup backup or reconcile ownership privately before reopening setup. Rolling back the binary preserves the schema and completed singleton, but restores the old setup race on incomplete installations.
