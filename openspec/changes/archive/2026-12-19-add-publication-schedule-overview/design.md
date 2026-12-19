## Context

The [proposal](proposal.md) joins the existing SP3 list, SP4 background delivery and SP5 editor. The API returns one current record per active entry, ordered with a view-bound cursor. It supplies the saved title and scheduler even when the outcome describes an earlier revision. A page is an observation of changing data. It carries no snapshot token or executor health check.

## Goals / Non-Goals

**Goals**

Keep a reader's place in the correct view, make stale observations recoverable and demonstrate the same publication and recovery behavior on both local runtimes.

**Non-Goals**

Keep all commands in the editor and all eligibility, lease, retry and atomic settlement decisions in the existing processor. Avoid a second source of schedule data, additional public fields, per-row build queries and browser-driven execution.

## Decisions

### 1. Guard the route and keep only the view in navigation

In `apps/admin/src/app/router/router.ts` add a protected sibling of Builds. Follow the Trash permission pattern with `can(session, "content:read")` and check before mounting the data component. Use the same permission for the resource in `widgets/admin-shell/navigation.ts`, including its path type, ordering and breadcrumb map. The shared navigation serves both layouts. The API still authorizes each request.

Use TanStack Router search `view=pending` or `view=results`, matching the API vocabulary. A bare route or unsupported value selects Scheduled. Ignore arbitrary cursor input. Use history-aware navigation so reload and Back restore the view. Render the screen in a new `pages/schedule` slice using the route API and public slice exports. Link to the typed entry route with model key and entry ID. A public path would exclude globals and route-less records. Re-read state in the editor before management.

### 2. Read and refresh a bounded list

Extend `shared/api` with an abortable, credentialed GET for `/api/v1/admin/publication-schedules`. Use the default 50 rows, encode opaque continuations, validate with `publicationSchedulePageSchema` from `@lacecms/contracts` and check the returned state belongs to the requested view. Use existing sanitized errors and request IDs. One joined page supplies every row. Do not fetch entry details to assemble it.

Use a separate Admin query key family scoped by account and view. TanStack Query owns the pages and page parameters in memory. Load more follows exactly the latest `nextCursor`. Serialize requests for a view. Refresh from page one on entry, view selection, focus or visibility return and explicit Refresh. Coalesce focus events. Replace the old chain with a fresh first page on successful refresh, even if several pages were open. Make the reset apparent and keep Load more available when appropriate. This bounds requests and avoids combining a new head with obsolete boundaries. A timer may update waiting labels locally. Avoid repeatedly polling every loaded page.

Do not display cached rows from a previous view while its replacement loads. Cancel superseded work and guard late responses across refresh, view or session changes. Deduplicate by active entry identity across pages. If the same entry reappears with a different version, discard the inconsistent continuation and offer a first-page restart. Versions are opaque. A successful refresh of either view makes the other view due for a fresh read on return. No claim of consistency across requests.

Keep accepted rows on recoverable failure, mark stale observations and distinguish retry from an invalid `422 /after` restart. Restart drops the rejected cursor and requests the first page. Stop protected rendering on denial, use existing session recovery only for 401 and remove private queries on sign-out. No URL cursor, browser storage or cache shared with the entry mutation state.

### 3. Present appointments and receipts consistently

Reuse the editor's local instant, server-time estimate, labels and safe reasons. Extract reusable formatting and presentation into a lower layer such as `entities/content` where needed, respecting §17 and keeping management in `features/publish-entry`. Use the most recent validated server `now` plus monotonic elapsed time for all pending rows. At the requested instant change the label to waiting until the server reports a result. A fast browser clock or disabled intake says nothing about completion.

Preserve API order including ties. Render saved title, model label, scheduler display name and local times with zone and applicable offset. Use the receipt for the actual revision. Keep build inspection in the editor and Builds. Give each view a specific empty state, distinguish loading and recoverable errors, use named links and buttons with visible focus and announce updates without stealing focus. Use one accessible reading order and token-based responsive layout for long names and dates. Fit the navigation sheet and rows at 375 CSS pixels in both themes.

### 4. Exercise delivery independently of the browser

Follow `tests/collection-publication.acceptance.mjs` with a dedicated `tests/publication-schedule.acceptance.mjs` in the cross-runtime project of `vitest.verification.config.mjs`. Extend `tests/support/cross-runtime-fixture.mjs` with opt-in clock and flag injection at composition and restart. Preserve existing defaults and real sessions. Start at a known instant compatible with session lifetimes and choose a future whole minute in a known browser zone. Advance server time explicitly. Browser clock changes alone cannot make work due.

Drive SP5 scheduling, separate writer saves and SP6 inspection in Chromium. Close authoring tabs before processing. Exercise Node's `pollPublicationSchedule` and the Worker's minute `scheduled` handler followed by its real Queue consumer with captured messages. Settle deferred work and repeat polling or redeliver the captured message. Use a controllable local build trigger so the test can inspect a pending build, release it or fail it independently. Do not bypass processing with SQL state edits, a direct publish call or mocked schedule responses.

Compare a distinct live baseline, scheduled draft and later writer value before and after the deadline. Check public reads, authenticated export, receipt revision and target, public version delta, one logical build obligation and the generated route's HTML from `apps/site` built against each actual export. Isolate other writes and settle baseline work before counting. A failed build keeps the last successful output. Test failure and recovery separately from a successful HTML build. Reuse Admin axe helpers, keyboard checks and mobile navigation.

### 5. Verify the operational handoff

Extend the local operations project around `tests/operations.acceptance.mjs` and its coordinated backup fixture. Exercise a restore with both unwanted and wanted overdue work plus a terminal result. Compare schedule identities, requested times and receipts alongside the existing SQL and object checks. Verify cancellation through a publisher session while paused and catch-up before enabling intake. Check the existing migration, drain, Queue and runtime suites for the complementary rollout cases. Keep these focused runs reproducible independently of full candidate verification.

The editing guide owns the reader and publisher journey. Import and MCP guidance explain later saves and successful immediate publication. The API reference owns list parameters and permissions. Operations owns the recovery sequence and links to Node, Cloudflare and environment guidance. Keep the read-only operator query for diagnosis. Record sanitized local evidence, commands and limitations in the change and maintained verification guide under their existing ownership rules.

## Risks / Trade-offs

- A moving boundary can omit a newly inserted row during paging → refresh starts a new traversal and stale continuations have an explicit restart.
- Queue dispatch may race inspection of a build → hold the local trigger at a known point, inspect committed data, then release and drain deferred work even on test failure.
- Local delivery can pass with a broken deployed binding → distinguish simulated providers, local consumers and real owner checks. Correlate safe schedule outcomes and build target versions without logging content or secrets.

## Migration Plan

SP6 adds no migration. For a first rollout, drain writers, claims, consumers and builds, verify coordinated backup and isolated restore, apply through 0009 once, repeat with zero new steps and synchronize configuration. Deploy matching API, Admin and executor with both flags off. Preserve operator Wrangler settings and verify the minute trigger, producer and matching consumer or the Node dispatcher.

Start restores paused. Reconcile saved drafts, scheduler authority, public output and builds in Schedule and the editor before resuming. Enable `LACE_SCHEDULE_PROCESSING_ENABLED` first, verify catch-up and ordinary dispatch, then enable `LACE_SCHEDULE_INTAKE_ENABLED` and check actual admission. For rollback, close intake, pause processing, drain old instances and claims and reconcile uncertain writes. Prefer forward repair. Otherwise restore matching pre-change SQL, media, binaries and configuration together and rebuild. Preserve historical upgrade paths and the migration ledger.
