## 1. Private schedule data and local time

- [x] 1.1 Add the entry schedule methods, query key and Admin test fixtures in design §1. Test the encoded path, same-origin credentials, PUT and DELETE guards and keys, strict response parsing, sanitized errors and request IDs.
- [x] 1.2 Implement the minute resolver, local presentation and server clock estimate in design §3. Test invalid dates, a spring gap, both fall offsets, fractional offsets, different viewing zones, clock skew and the exact due boundary with controlled clocks.
- [x] 1.3 Add the entry-scoped schedule query and refresh policy. Test open, focus, visibility, bounded non-overlapping polling, failed-read retry, disabled intake, navigation, sign-out and late responses with the route harness.

## 2. Reader and writer experience

- [x] 2.1 Render schedule read states, actor, requested time and waiting status in the publication card. Verify a viewer sees live and scheduled state together across model kinds without private identifiers, raw timestamps or management actions.
- [x] 2.2 Show all terminal receipts and covering build evidence per design §5. Test actual time and revision, every reason, absent history, coalesced and failed builds, terminal polling and separation from local dispatch.
- [x] 2.3 Integrate authoring warnings and lifecycle refresh per design §§1–2. Test Save and its shortcut, both revert paths, immediate publish, unpublish, Trash and duplication. Assert existing impact and discard safeguards and no extra cancellation request.
- [x] 2.4 Reconcile changed receipts with entry and list data. Extend entry refresh tests for clean adoption, unchanged draft revision with new live state, dirty conflicts, unfinished controls, validation and retained navigation protection.

## 3. Publisher review and management

- [x] 3.1 Extend the existing Publish dialog with optional schedule review. Test the immediate default on reopen, unchanged Save and publish, separate save for dirty forms, explicit latest-draft consent, delay and delivery guidance, provisional routes, globals and route-less records.
- [x] 3.2 Connect local date, time and offset selection. Verify gap errors, repeated-minute choice, UTC confirmation, future validation and renewed consent after selection, zone, revision or version changes.
- [x] 3.3 Wire create, change time and confirmed cancellation per design §4. Test initial null and subsequent observed versions, takeover by another publisher, replacement of a result, paused intake, dirty cancellation and mutual exclusion with saves and lifecycle actions.
- [x] 3.4 Preserve ambiguous attempts and handle definitive rejection. Test lost PUT and malformed DELETE responses, exact retry after refresh, execution or pause, 409 re-review with a fresh key, 422 correction, unavailable intake and inactive entries.
- [x] 3.5 Verify session and keyboard behavior across the integrated editor. Test role loss during review and retry, 401 recovery versus 403 denial, focus containment, dismissal, error focus, accessible announcements and focus return when the trigger disappears.

## 4. Documentation and verification

- [x] 4.1 Update architecture §17 and the public editing guide for permissions, local time, consent, warnings, cancellation, recovery and build timing. Check links and run `pnpm docs:check`. Keep the overview and integrated delivery guide in SP6.
- [x] 4.2 Run focused Admin suites and `pnpm --filter @lacecms/app-admin test`. Record evidence for the eight SP5 roadmap cases, controlled clock and session tests, and existing publication and lifecycle regressions in this change's `verification.md`. Distinguish controlled responses from SP6 runtime journeys.
- [x] 4.3 Run `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-publication-schedule-editor --type change --strict`. Record passing results and verify that no migration, runtime change or overview route was introduced.
