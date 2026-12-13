Each numbered section is one implementation session for `add-entry-trash`. For a single-session request, resume at the first unchecked task in the first unfinished section unless the user names a section. Verify each task before checking it off. Stop at the session boundary and report the checks run, any remaining work and the next session. If a check fails, leave the affected task open.

## 1. TR1 — Architecture and retention policy

- [x] 1.1 Amend architecture §§8–10, 12, 14–17 and 21–22 before changing code. Cross-check the two-snapshot rule, physical purge boundary, group build obligation, permission matrix and rollback restriction against design decisions 1–6 and run the architecture checks.
- [x] 1.2 Implement runtime-only retention normalization in `packages/config` and propagate it through both compositions. Test omission, 30, null, seven, invalid and overflowing inputs and unchanged projection hashes per content-model-configuration.

**Session checkpoint** — Both runtimes accept the same retention settings without changing model hashes.

## 2. TR2 — Permissions and application contracts

- [x] 2.1 Add `content:purge` to domain and closed session contracts, declare application operations and preserve credential allowlists. Test every role, session serialization and denial of direct delegated, import and build access per content-domain-rules and content-use-cases.
- [x] 2.2 Define the portable commands, outcomes, review evidence, worker ports and clock-based deadline rules for entry-trash and entry-trash-groups. Unit-test permission checks before protected reads, publication escalation, paused retention and deadline arithmetic.

**Session checkpoint** — The permission matrix and deadline rules pass independent tests with a controlled clock.

## 3. TR3 — Schema and migration

- [x] 3.1 Update Drizzle metadata, membership sequence, review, group and item storage and indexes per sqlite-schema-and-migrations. Generate the next migration via `pnpm db:generate`, update ledger and packaged assets and pass `pnpm db:check` plus populated and fresh migration tests on SQLite and D1.

**Session checkpoint** — Fresh and upgraded stores agree on the schema and existing content remains active.

## 4. TR4 — Active content visibility

- [x] 4.1 Enforce active membership in shared list, count, detail, cursor, slug, picker, preview, export, MCP and import queries and ordinary mutation guards. Add shared repository fixtures proving inactive exclusion before pagination, no upsert collision and stale publication rejection.

**Session checkpoint** — Seeded retained drafts stay out of active results and stale writes cannot change them.

## 5. TR5 — Trash queries and configuration sync

- [x] 5.1 Implement shared trash list, total, literal title search, collection filter, stable cursors, deadline status and actor fallback. Verify tied timestamps, foreign cursors, removed accounts, persisted model labels and indexed page plans on both adapters.
- [x] 5.2 Include retained drafts in configuration-synchronization, evolution and backup. Test rename, defaults, hinted removal, block migration, projection changes, stale plans, retained-only model refusal and successful removal after purge.

**Session checkpoint** — Retained drafts can be found and migrated, and a model containing only retained drafts cannot be removed.

## 6. TR6 — Move one entry to Trash

- [x] 6.1 Replace physical entry DELETE with the guarded move in the shared removal plan. Test draft-only, changed publication, route-less publication, reference review, preview invalidation, removed snapshot build identity, stale guard and injected rollback on both databases.

**Session checkpoint** — A move preserves the saved draft and removes any publication atomically on SQLite and D1.

## 7. TR7 — Restore and purge one entry

- [x] 7.1 Implement restore, manual purge and due-only physical purge with guarded revisions and membership updates. Test Undo after repeated moves, same-clock races, incompatible model, retained block keys, occupied slug, restored attribution, cascade isolation and no publication work.

**Session checkpoint** — Restore returns the original ID as a draft. An old request cannot affect a later deletion.

## 8. TR8 — References and media protection

- [x] 8.1 Update internal-url-links and entry-reference-fields reads, impact evidence, saved graph checks and restore warnings. Test surviving inbound IDs, suppressed inactive sources, missing target retention, cycle proof, target return and publication or preview refusal until valid.
- [x] 8.2 Update media-use-cases usage projection reads and protect ordinary deletion, detach admission, direct steps and finish. Test mixed use, hidden blocks, SEO, interrupted detach, viewer redaction and final reference release without binary deletion.

**Session checkpoint** — References reconnect by ID and retained media cannot be deleted or detached, including during a resumed operation.

## 9. TR9 — Review and admit bulk operations

- [x] 9.1 Implement bounded actor-bound reviews, expiry, consent checks and durable idempotent admission per entry-trash-groups. Test invalid scopes, duplicate and excessive selections, mixed restore, both acknowledgment kinds, expired reviews, key conflicts and lost acknowledgments.

**Session checkpoint** — One confirmed selection produces one durable group even when the response is lost.

## 10. TR10 — Process selected entries

- [x] 10.1 Implement ordered group moves and selected restore and purge under live authority and lease checks. Verify reverse dependency order, changed risks, independent successes, permission loss, retry exhaustion and atomic row outcome rollback in shared repository contracts.

**Session checkpoint** — Dependent entries run in the correct order and each member has an independent, durable outcome.

## 11. TR11 — Empty Trash and close groups

- [x] 11.1 Implement reviewed whole-site emptying with guarded membership and bounded sequence windows. Test over 100 entries, same-count replacement before admission, concurrent restore and re-trash, late additions, skipped totals and restart between windows.
- [x] 11.2 Implement fenced group closure via the shared event compiler per site-build-dispatch. Inject a crash after a public removal and before closure, verify exactly one covering request with correct actor and version after recovery, and verify no build for draft-only or cleanup groups.

**Session checkpoint** — A resumed cleanup preserves later arrivals. Repeated closure cannot duplicate a covering build.

## 12. TR12 — Background processing and automatic cleanup

- [x] 12.1 Wire Node polling, Worker queue delivery, independent scheduled progress, due entry sweeps and expired review and result cleanup through local and generated deployments. Use a fake clock and runtime tests to verify pause, resume, permanent null deadlines, duplicate delivery, missing queue, seven-day replay expiry and safe diagnostics.

**Session checkpoint** — Both deployments resume interrupted work without a browser and honor the original deadlines across a pause.

## 13. TR13 — Single-entry REST API and Trash list

- [x] 13.1 Implement strict DTOs, Hono routes and typed admin client methods for the Trash list, single move, restore and permanent deletion, including the `Trash-Revision` header and retained media and reference markers per rest-contracts. Enforce session, origin and no-store rules. Test both runtimes for malformed requests, incorrect titles, stale revisions, permissions and private data. Run `pnpm openapi:generate` and `pnpm openapi:check`.

**Session checkpoint** — The generated API and typed client agree on browsing, moving, restoring and purging a single entry.

## 14. TR14 — Bulk REST API and result recovery

- [x] 14.1 Implement strict DTOs, Hono routes and typed admin client methods for review, confirmation, group status and recovery by request key per rest-contracts. Enforce session, origin and no-store rules. Test both runtimes for invalid selections, expired reviews, mismatched confirmations, cross-actor access, lost responses and conflicting replays. Run `pnpm openapi:generate` and `pnpm openapi:check`.

**Session checkpoint** — The submitting user can recover the same group after a lost response. Other accounts cannot read it.

## 15. TR15 — Collection actions and editor confirmation

- [x] 15.1 Update the shared row and editor dialog and actions per admin-draft-editor, admin-draft-editor-publication and admin-remote-state-and-lists. Test explicit confirmation without typing, impact review, unsaved edits, failure, cancellation, focus return and revision-bound Undo.
- [x] 15.2 Share collection selection with bulk moves while preserving publication behavior. Test editor eligibility, loaded-only select all, query reset, mixed publication summary, reviewed risks, changed revisions and cancellation without mutation.

**Session checkpoint** — Writers can confirm eligible moves and undo a single move. Publication selection still works.

## 16. TR16 — Trash screen and single-entry actions

- [x] 16.1 Add protected Trash navigation, count and responsive screen per admin-application-shell and admin-entry-trash. Test route denial, account switching, search, filters, load more, empty and error states, time boundaries, paused cleanup and no inactive editor access.
- [x] 16.2 Add single Restore and Delete permanently actions to Trash. Test immediate restore, unresolved-reference warnings, Open entry, exact saved-title confirmation for purge, denied actions, stale revisions and cache refresh.

**Session checkpoint** — Writers can find and restore retained entries. Only administrators can permanently delete them.

## 17. TR17 — Bulk actions and usage indicators

- [x] 17.1 Add bulk restore, permanent deletion of selected entries and site-wide Empty trash. Recover group results for all actions, including moves, and invalidate affected caches. Test restore without typing, typed `DELETE` for irreversible groups, total scope under filters, partial completion after refresh, account isolation and fresh confirmation on retry.
- [x] 17.2 Update reference controls and media details per admin-draft-editor-fields and admin-media-library. Verify In trash, Deleted entry, reconnection, blocked detachment, inactive links and viewer privacy in component tests.

**Session checkpoint** — Results survive refresh, filtered views disclose the full cleanup scope and usage indicators reflect the current state.

## 18. TR18 — Integration, documentation and final checks

- [x] 18.1 Exercise move, restore, republish, manual and automatic purge and interrupted groups in Node and actual local D1 fixtures. Record statement, bind, payload and full Worker invocation budgets including scheduled recovery, proving the 50-query ceiling and parity.
- [x] 18.2 Run browser journeys on desktop and narrow layouts covering both writer roles and viewer denial, keyboard navigation, dialogs, partial results and account isolation. Include the new route and dialogs in accessibility checks and verify existing publication flows.
- [x] 18.3 Update the public editing, media, configuration, sync, API, operations and deployment guides plus internal migration and verification notes and the backlog. Verify documentation links and examples for null retention, overdue work, saved-only recovery, new permission, DELETE compatibility and safe upgrade or rollback.
- [x] 18.4 Run the relevant focused suites followed by root `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-entry-trash --type change --strict`. Record results and any external verification limits before requesting archive.

**Session checkpoint** — Report the verification results and any unresolved checks. Leave archiving for an explicit request.
