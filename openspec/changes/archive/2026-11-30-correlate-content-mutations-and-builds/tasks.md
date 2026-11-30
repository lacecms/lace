## 1. Return the committed queue identity

- [x] 1.1 Carry the surviving build event ID and commit-time target version through the guarded publish, unpublish and published-delete plans and both repository adapters. Extend the shared repository contract to check a new event, two publications coalescing, a publication after claim, replay with older stored result data, and rollback with unrelated pending work. Verify on Node SQLite and local D1, including existing D1 batch, query and bind budgets.
- [x] 1.2 Expose bounded command metadata to a request-local observer while preserving existing use-case call forms and DTOs. Test draft create/save/revert/duplicate and both forms of delete, publication, unpublication and replay. Verify committed IDs, absence of build receipts for draft-only work and absence of a successful notification after a rejected write.

## 2. Connect transport and background work

- [x] 2.1 Attach command metadata to the existing Hono completion record for REST and supported MCP writes. Complete streamed MCP records after the SDK exchange and verify the response request ID, resolved actor, affected entry/model and tool outcome with the SDK on both runtimes. Interleave two requests and test validation, stale revision and authorization failures. Assert allowlisted keys and absence of sentinel draft text, idempotency keys and credentials in captured logs.
- [x] 2.2 Log model and durable group ID on successful group submission, including replay. Verify each runtime's existing closure summary against the group's stored receipt, covering both a closed group with newly published members and one with no build. Check that the log size is independent of selection length and that group admission never claims to have dispatched a build.

## 3. Verify the operator workflow

- [x] 3.1 Extend `tests/operations.acceptance.mjs` on Node and Worker/local D1 to retrieve the request record by the returned ID and follow its event to the exact authenticated build detail. Exercise successful and failed builds and match the failed build's ID and closed reason to its dispatcher error log. Run the focused operations cases and `pnpm verify:operations`; retain sanitized evidence in the runner's per-run output.
- [x] 3.2 Update the public Operations guide, generated `docs/lace-operations.md` and `docs/verification.md` with a redacted worked example for single and grouped publication. Explain pending claim, coalescing, provider acceptance and actual build outcome. Replace the specific §21 gap once verified and retain the limitation on durable audit history. Check generated guide fixtures and `pnpm docs:check`. Record the session in the extensibility roadmap.
- [x] 3.3 Run the affected source and packaged tests, `pnpm compat:mcp`, root typecheck, lint, format check, `pnpm openapi:check` and strict OpenSpec validation for this change and the repository. Check that no SQL migration, HTTP response field or MCP output shape was introduced.
