## Context

Both platform implementations of `changePassword` in `src/security/account.ts` verify the old hash, then compare it again on the credential write. The session, OAuth and import-token actions depend on the session option. Both adapters funnel account suspension through `mutateUser`. Reset issuance already deletes superseded, unconsumed digest rows, and confirmation checks the verifier and current enabled state inside its transaction or guarded D1 batch.

## Goals / Non-Goals

Invalidate recovery authority at the account mutation's commit point without changing the public request response, one-hour lifetime, password rules, email delivery or administrative fallback link. Preserve the independence of sessions and other grant types.

## Decisions

- Reuse the existing account-scoped deletion of unconsumed rows in `password_reset_tokens`. Cover every issuer, including direct account creation. Compare database order rather than timestamps; events can share a millisecond. Update the security adapters without expanding the application port.
- On SQLite perform deletion in the existing transaction after a successful credential compare-and-set, regardless of `keepSessionId`. For suspension put deletion in the successful disable branch behind last-admin protection. During reactivation of a previously disabled account, also clear outstanding legacy rows atomically. An enabled-to-enabled update preserves valid links.
- On D1 include equivalent guarded statements in the same batch. Reuse the operation-specific salted winning credential guard and the guarded disable mutation. For reactivation guard legacy cleanup on the prior disabled state within the same batch. Read the revoked count from the session deletion result only, including zero when it was not requested. An unguarded follow-up delete could revoke a later legitimate issuance or apply after a refused change.
- Preserve the existing confirmation guard. If confirmation commits first, a competing password change verified against the old hash loses its compare-and-set. If the event commits first, confirmation has no authority for any side effect. A request to issue a fresh link is ordered by its committed issuance; delayed delivery cannot reactivate a deleted verifier.

## Risks / Trade-offs

The legacy schema does not record every past suspension or change as a recovery event. For an already re-enabled account, upgrading alone cannot identify all links invalidated by historical events without also cancelling valid links. Preserve unaffected links. Document the residual lifetime (at most the remainder of one hour) and that issuing a fresh link immediately supersedes an old one for a known affected enabled account. Accounts still disabled at rollout are protected when re-enabled.

## Migration Plan

Use existing digest rows and indexes with no schema migration or global token purge. Update all instances handling account writes before claiming full protection. Verifiers removed by a committed event stay absent through restart or binary rollback. Reverting the fix loses protection for subsequent events.
