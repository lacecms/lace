## 1. Protected Library route and list client

- [x] 1.1 Add the private list read and account/view query keys from design §2. Test same-origin credentials, abort, cursor encoding, both views, malformed and wrong-view payloads, sanitized errors and request IDs.
- [x] 1.2 Add the Schedule route, breadcrumb and shared Library item from design §1. Verify desktop and mobile order, current location, pending session, sign-in return, denied direct access without a list request and visibility during paused intake.
- [x] 1.3 Bind Scheduled and Results to validated URL search. Test default and invalid views, reload, Back and Forward, explicit tab selection and exclusion of cursors from navigation.

## 2. Current appointments and results

- [x] 2.1 Render both read-only views per design §3. Test saved titles, model labels, scheduler fallback, local offsets, server-clock skew, exact waiting boundary, tie order, all results and reasons, actual revision and published target version even after another save. Keep editor presentation tests passing.
- [x] 2.2 Link every model kind to its existing editor. Verify the roadmap's mixed viewer list, a route-less record, publisher management in the editor and refreshed views after replacement, cancellation, Trash and follow-up scheduling.
- [x] 2.3 Implement Load more and first-page refresh per design §2. Test focus and visibility return, explicit refresh, equal-time boundaries, changed versions, a disappearing continuation, out-of-order responses and no duplicate entries.
- [x] 2.4 Cover loading, distinct empty states, retryable failures, stale rows and restart on `422 /after`. Test sign-out during paging, account replacement, 401 recovery and 403 denial with no retained protected display.
- [x] 2.5 Extend Admin browser checks to both views. Verify named controls, keyboard operation, visible focus, long labels at 375 CSS pixels and WCAG A/AA in both themes. Run the focused browser checks and `pnpm --filter @lacecms/app-admin test`.

## 3. Cross-runtime browser acceptance

- [x] 3.1 Extend the isolated runtime fixture and register the SP6 journey per design §4. Verify opt-in server clocks, flags, real sessions, Node polling, Worker minute discovery and captured Queue delivery, cleanup and unchanged defaults for existing journeys.
- [x] 3.2 Drive scheduling, tab closure and a later editor save through Chromium on both runtimes. Check the original live read, export, version and rebuilt HTML immediately before due. Execute without a browser, repeat delivery and verify exactly one public increment and logical build request.
- [x] 3.3 Reopen Schedule before build completion. Match Results to the receipt, check the deployed-state wording, then finish the local build and inspect actual Astro HTML for the later revision and exclusion of drafts, private metadata and credentials.
- [x] 3.4 Exercise invalid later drafts, scheduler demotion and manual cancellation on both backends. Verify reasons, absence of public or build changes and no revival after correction, authority restoration or delayed delivery.
- [x] 3.5 Fail a controlled build after publication and verify the receipt, previous successful HTML and failed build evidence. Schedule another update, verify replacement without a public change, then run it and check the new output.
- [x] 3.6 Repeat viewer keyboard and mobile checks with real data and audit both views and schedule confirmation in both themes. Build the fixture prerequisites and run `pnpm exec vitest run --config vitest.verification.config.mjs tests/publication-schedule.acceptance.mjs` with both runtimes passing and no skipped cases.

## 4. Rollout and restore verification

- [x] 4.1 Verify the existing populated 0008 to 0009 migration and repeat, configuration synchronization, matching components and closed defaults on both stores. Exercise the Node dispatcher and Worker minute trigger, producer and consumer, including absent Queue with immediate publication intact. Record the focused suite results.
- [x] 4.2 Extend the coordinated operations drill per design §5. Verify writer and claim drain before capture, restore SQL and original objects in isolation with both flags off and compare two overdue appointments and a terminal receipt alongside the existing content and media checks.
- [x] 4.3 Inspect and cancel one restored appointment as a publisher. Verify delayed delivery stays harmless, processing alone catches up the other once with build dispatch, then enable and verify new intake on both runtimes.
- [x] 4.4 Check rollback with unsettled work, reconciliation, matching pre-change stores, binaries and configuration and a rebuild. Run the focused operations cases through `vitest.verification.config.mjs` and distinguish simulator evidence from remote restore and deployment checks.

## 5. Guidance and final checks

- [x] 5.1 Update architecture §17 and English/latest editing, import, MCP and API guidance. Check the journey from Library to editor and build evidence, latest-draft consequences, permissions, view order, cursor restart and result replacement against the browser and API cases.
- [x] 5.2 Complete Operations, Node, Cloudflare and environment guidance per the migration plan. Verify activation, paused review and rollback against the drills, retain historical upgrade instructions and operator Wrangler settings, check changed-page verification metadata and run `pnpm docs:check` and the documentation link and reference tests.
- [x] 5.3 Update `docs/verification.md` with reproducible commands, prerequisites, scope and outstanding owner checks. Record sanitized results for the three SP6 roadmap scenarios, failure cases and operations drills in this change's `verification.md`. Identify workspace checks separately from exact-artifact and real deployment acceptance.
- [x] 5.4 Run `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-publication-schedule-overview --type change --strict`. Record results and verify that the existing API, migration set, production defaults and editor-only management boundary are preserved.
