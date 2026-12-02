## 1. Invalidate recovery in the account mutation

- [x] 1.1 Extend the Node account security adapter's password compare-and-set and successful disable transaction to invalidate pending verifiers for the target. Cover legacy rows on disabled-to-enabled transitions. Verify SQLite contracts for both session options, reported session counts, failed current password, refused last-admin disable, ordinary enabled-user edits and unaffected second users.
- [x] 1.2 Apply equivalent guarded writes in the Cloudflare adapter's existing D1 batches. Keep session counts independent of reset rows removed. Run the same shared cases on local D1, including a refused update and a successful update with zero other sessions.
- [x] 1.3 Extend shared password/session and user contract coverage to exercise public, admin-issued and first-password links, concurrent confirmation/change/disable and fresh issuance before and after each event. Use commit-order assertions, restart coverage and pre-upgrade rows. Verify password, session and grant outcomes, including the case where a competing password change loses its compare-and-set.

## 2. Verify public behavior and upgrade guidance

- [x] 2.1 Through supported Node and Worker routes verify the existing 410 envelope after change and disable/reactivation, the uniform public request response, administrator reissue after reactivation and successful fresh-link confirmation. Verify permissions, email fallback and current-session behavior with the existing account route suites.
- [x] 2.2 Update account and operator guidance for old links, first-password reissue and legacy events predating rollout. Match the procedures to the tested flows and explain the one-hour upper bound for otherwise indistinguishable legacy links.
- [x] 2.3 Run the focused SQLite, local D1, account and API suites, followed by root `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate invalidate-stale-password-reset-links --type change --strict`.
