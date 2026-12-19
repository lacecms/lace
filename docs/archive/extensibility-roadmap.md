# Lace Extensibility Roadmap

Archived 2026-12-12. EX1–EX8 are complete. The scheduling notes and progress
log below record decisions at the time. See the [backlog](../../backlog.md)
for future work and [verification](../verification.md#outstanding-verification)
for outstanding commands and owner checks.

> Selected 2026-11-14 after the [refactoring roadmap](refactoring-roadmap.md)
> (RF1–RF8, RF9A–RF9B) and the four changes from the API, backend and database
> audit of 2026-11-14 were archived. Carries over the unfinished test
> foundation sessions (RF9C–RF9F) and plans every open audit finding. The goal
> is that new features (revision history, webhooks, locales, new model kinds,
> another API version) cost one definition each instead of one copy per runtime.

Future work outside this roadmap stays in the root [backlog](../../backlog.md).

## 1. Purpose and source of truth

This roadmap records the owner's selection, the delivery order, the session
boundaries and a compact description of what each step changes and how.
Detailed tasks are written later, one just-in-time OpenSpec change per
session.

Authority follows `AGENTS.md`:

1. [architecture](../architecture/README.md) owns product scope and
   invariants.
2. [`openspec/specs/**`](../../openspec/specs) owns accepted capability behavior.
3. The selected active OpenSpec change owns the proposed delta.
4. This document owns delivery order, session boundaries and recorded
   decisions for this roadmap.

Steps that change an architecture invariant list the sections to update. The
architecture is updated in the same OpenSpec change, before code, with a short
ADR under [`docs/adr/`](../adr) when a recorded decision changes.

## 2. How to use this roadmap

The conventions of the archived
[refactoring roadmap](refactoring-roadmap.md) apply unchanged:

- A **session unit** is one cohesive change set that can be implemented,
  reviewed and verified independently. It maps to one OpenSpec change.
- Size labels: **S** one session, **M** two sessions, **L** three or more.
- OpenSpec change names use the prefix `ex<step><session>-`, for example
  `ex01a-test-size-ceiling` or `ex02a-shared-write-plans-entries`.
- **Behavior-preserving changes** carry `proposal.md`, `design.md` and
  `tasks.md` without delta specs. Gate: existing tests pass with only import
  paths changed, public package exports stay byte-identical, and
  `pnpm spec:validate` stays green.
- **Behavior-touching changes** carry delta specs and the full completion
  gate: runtime validation, types and negative tests; Node SQLite and D1
  parity through the repository contract suite; the narrowest relevant tests,
  then root typecheck, Oxlint, Oxfmt check and strict OpenSpec validation;
  documentation in the same change.
- Each session ends by moving a row of the baseline table in §3 to its new
  value in the progress log.
- "Open questions" in a session are settled with the owner while writing that
  session's specification, not before.
- A session that splits or moves test files types the new companions or lists
  them explicitly in `scripts/test-typecheck-baseline.json`.

Status values: `planned`, `proposed`, `in progress`, `done` (archived).

### BP1 — Collection bulk publication

[BP1 tasks](../../openspec/changes/archive/2026-11-28-add-collection-bulk-publication/tasks.md) were completed in one
archived change across four session gates.

| Session | Verification gate |
| --- | --- |
| BP1A | SQLite and D1 admit, fence and resume confirmed members, preserve row outcomes and atomically close with one covering build request when needed. |
| BP1B | Authorized admin REST admission and result reads work with bounded Node development and VPS processing across restarts. |
| BP1C | Queue delivery, indexed cron recovery and deployment configuration pass measured local D1 limits. |
| BP1D | Administrators select loaded rows, recover results and retry reviewed failures through the collection table on both deployments. |

## 3. Baseline (commit `5bb4cba5`, 2026-11-14)

Already settled by the audit changes and not repeated here: idempotency
expiry and cleanup, snapshot foreign-key indexes, one snapshot-deletion rule
on both runtimes, OpenAPI matching enforced behavior, post-commit dispatch
from committed outbox work, and `401 AUTHENTICATION_REQUIRED`.

| Area | Measure | Baseline |
| --- | --- | --- |
| Tests | test files above 1,000 lines | 8 package tests: `platform-node` `index.test.ts` (1,610), `test-utils` `store/entries.test.ts` (1,328) and `store/media.test.ts` (1,166), `platform-cloudflare` `worker.test.ts` (1,287), `server` `routes/content.test.ts` (1,197), admin `admin-client.test.ts` (1,122) and `EntryPage.test.tsx` (1,082), `sdk` `published-site.test.ts` (1,093); plus `scripts/fixtures/oauth-mcp/compat.test.mjs` (1,759) |
| Tests | test files with `@ts-nocheck` | 132: `contracts` 27, `cli` 21, `db` 18, `platform-node` 12, `platform-cloudflare` 12, `content` 10, `application` 10, `server` 9, `apps/api` 4, `sdk` 2, `create-lace` 2, `apps/builder` 2, `astro`, `mcp`, `render` 1 each |
| Writes | SQL write statements per implementation | `platform-node` 97, `platform-cloudflare` 99, shared in `db` 60 |
| Writes | runtime repository modules | 8 Node and 10 D1 modules (5,575 lines), two 450-line facades |
| Writes | port implementations | 3: Node SQLite, D1 and the `test-utils` in-memory store (1,671 lines), which the repository contract suite does not run against |
| Writes | configuration synchronization | each runtime interprets planned operations and writes `content_models` itself |
| Writes | conflict detection | 3 places map SQLite error-message substrings |
| Writes | authentication-vendor coupling | 7 content queries join Better Auth's `user` table |
| Events | outbox typing | `type: string`, `payload: JsonObject`; event literals in 9 production files including SQL and a partial index; payload built in JS on Node and with `json_patch` on D1 |
| Events | event emission | build requests are a side effect of `bumpPublicState`; use cases emit no events |
| Routes | `/api/v1/...` literals | 92 in `server`, `platform-cloudflare` and `mcp`; body limit, rate limit, import allowlist and 401 challenge choice match paths |
| Routes | authorization outside use cases | 12 route-level checks for tokens, users, settings and accounts; MCP cannot reuse them |
| Routes | `as never` casts in route handlers | 29, rooted in the untyped `validationHook` |
| Routes | build export when `capabilities.buildTokens` is absent | token check skipped (fail-open; only tests omit it) |
| HTTP | optimistic concurrency | 3 mechanisms (`expectedRevision`/`If-Match`, media ETag from `updatedAt`, `expectedPublishedSnapshotId`); entry `GET` returns no ETag |
| HTTP | pagination | OAuth connections use a nullable, transparent cursor; users and invitations are unpaginated; builds are capped at 100; MCP takes `limit` as a number, REST as a string |
| Models | kind literal comparisons | 32 non-test backend and admin files; `isSingletonKind = kind !== "collection"` |
| Limits | list query limits | Node and Cloudflare limits live in `@lacecms/content`; application silently defaults to the Node limits |

## 4. Delivery overview

| Step | Topic | Size | Sessions | Status |
| --- | --- | :---: | --- | --- |
| EX1 | Test foundation (from RF9C–RF9F) | L | EX1A → EX1B → EX1D; EX1C after EX2D | done |
| EX2 | Shared write plans | L | EX2A → EX2B → EX2C → EX2D | done |
| EX3 | Typed outbox events | M | EX3A → EX3B | done |
| EX4 | Route policies and security use cases | L | EX4A → EX4B → EX4C → EX4D | done |
| EX5 | Model kind descriptor | S | EX5A | done |
| EX6 | Trusted client identity and production Compose ingress | M | EX6A and EX6B independent | done |
| EX7 | pnpm 12.21.0 toolchain | S | EX7A | done |
| EX8 | Coordinated backup and recovery | M | EX8A → EX8B | done |

**Deployment maintenance outside EX1–EX7:** the owner selected
[`adopt-silo-object-storage`](../../openspec/changes/archive/2026-11-17-adopt-silo-object-storage/)
as one maintenance unit. It replaces the unavailable default MinIO image
with pinned SILO across repository and generated Node Compose deployments,
and verifies the template and media volume transitions together. The Node S3
and native R2 boundaries and the release preparation sequence stay in place.

**MP1 — Admin media performance:** the owner selected
[`add-admin-media-thumbnails`](../../openspec/changes/archive/2026-11-24-add-admin-media-thumbnails/)
as one maintenance session outside EX1–EX7. It covers durable private CMS
thumbnails and explicit 24-item continuation in the media library and picker.
The session verifies both together against the same populated browser fixture
and measures cold generation and stored reads on Node and Cloudflare. Public
delivery and Astro image processing are outside MP1.

**MP2 — Published Astro image placeholders:** the owner selected
[`use-media-thumbnails-for-astro-placeholders`](../../openspec/changes/archive/2026-11-24-use-media-thumbnails-for-astro-placeholders/)
as one maintenance session after MP1. Astro uses the existing private CMS
derivative for inline blur in optimized published builds. Verification covers
build-token access on Node and Cloudflare, cold and warm build requests, and
painting on a slow connection in Chromium.

**AC1 — Direct admin account creation:** the owner requested
[`add-admin-user-creation`](../../openspec/changes/archive/2026-11-24-add-admin-user-creation/)
as one maintenance session outside EX1–EX7. It covers permission-gated direct
account creation, the first-password handoff with and without email, and the
last-administrator guard on Node and Cloudflare.

Dependencies:

| Session | Depends on | May run in parallel with |
| --- | --- | --- |
| EX1A | — | EX4A |
| EX1B | EX1A | EX2A–EX2D (except the `db` tests, which move to EX1C) |
| EX1C | EX2D | EX3, EX4 |
| EX1D | — | everything |
| EX2A | EX1A | EX4A |
| EX2B | EX2A | EX4 |
| EX2C | EX2B | EX4 |
| EX2D | EX2C | EX4 |
| EX3A | EX2B | EX2C, EX4 |
| EX3B | EX3A, EX2D | EX4 |
| EX4A | EX1A | EX2 |
| EX4B | EX4A | EX2, EX3 |
| EX4C | EX4B | EX2, EX3 |
| EX4D | EX4C, EX2D | EX3 |
| EX5A | EX2C | EX3, EX4 |
| EX6A | — | EX6B and sessions outside EX4 |
| EX6B | — | EX1–EX5, EX6A |
| EX7A | RC5 publication | EX1–EX5 when validation can use a separate checkout |
| EX8B | EX8A | — |

**Order rationale:** EX1A first, because `worker.test.ts` and the
`platform-node` tests that EX2 rewrites must already be split. The selected
order after EX1B is EX1D → EX2A–EX2D → EX1C. EX2 precedes EX3 because typed
events are enqueued by write plans; doing EX3 first would
write the enqueue path twice. EX4 touches the HTTP layer only and runs beside
EX2. EX1C types platform and `db` tests after EX2 has moved them, as RF9E
waited for RF5. EX5 follows EX2C because configuration synchronization is the
largest consumer of model kinds.

EX6A and EX6B are complete. EX4A can reuse the corrected client identity
handling and its regression tests.

RC5 uses pnpm `12.3.4`. EX7A updates the release toolchain after RC5 publication.

**If the next feature is already known:** webhooks move EX3 before EX2
(accepting a second enqueue path for one step); CE12 revision history adds a
snapshot role marker and a decision on media `RESTRICT` references to EX2A;
locales, multiple sites or Postgres need an ADR before any session (§5).

**Deferred, stays in the backlog:** compacting idempotency `response_json`
(only rows near the 2 MB D1 limit); keeping `site_builds.published_snapshot_id`
after the next publication instead of `SET NULL`; ETag, `Cache-Control` and
CORS on public reads (needed by SSR, preview or mobile clients); one public
endpoint family per content kind; a generated admin API client; pruning
`openspec/changes/archive`.

## Pre-1.0 priority PV1 — Protected saved-draft preview

**Selected:** 2026-11-17. **Status:** Verified through PV1F and archived on
2026-11-21. **Session unit:** PV1,
[`add-protected-draft-preview`](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/proposal.md).
The owner selected this as the first product priority before Lace 1.0, outside
EX1–EX7. It does not depend on the unfinished EX5/EX7 work or combine their
sessions. PV1 is an explicit staged exception to one session per change: one
proposal defines the complete contract, with six independently verified
checkpoints and an initial estimate of 6–10 working sessions. Apply one
checkpoint at a time and record its evidence and remaining tasks. On 2026-11-18,
the owner approved implementing task 6.1 against the locally verified PV1E
protocol before the disposable real-provider run in 5.5. Task 5.5 passed on
2026-11-21. The final PV1F gate passed on the same date. Preview creation
was disabled in the deployment entry points at archive time.

| Checkpoint | Scope | Completion evidence |
| --- | --- | --- |
| PV1A | Lifecycle, immutable inputs, SQLite/D1 persistence | [Verified on SQLite and local D1](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/verification.md) |
| PV1B | Session handoff and protected artifact delivery | [Verified on SQLite/SILO, local D1/R2 and Chromium](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/verification.md#pv1b-verified-on-2026-11-17) |
| PV1C | Astro single-route integration | [Verified with packed sites and Chromium](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/verification.md#pv1c-verified-on-2026-11-17) |
| PV1D | Fixed VPS runner and publication priority | [Verified with Docker, SILO, Nginx and Chromium](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/verification.md#pv1d-verified-on-2026-11-17) |
| PV1E | GitHub runner and private R2 | [Verified on GitHub Actions, Worker, D1 and private R2](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/verification.md#pv1e-real-provider-acceptance-on-2026-11-21) |
| PV1F | Admin, documentation and complete acceptance | [Tasks 6.1–6.7 verified](../../openspec/changes/archive/2026-11-21-add-protected-draft-preview/verification.md#pv1f-final-acceptance-on-2026-11-21), including packed Node and local Worker acceptance, Chromium, upgrade, rollback and the root quality checks. |

Scope: saved routed pages/collection entries, explicit single-page generation,
one preview per entity, one active generation per installation, protected
resources and a session-bound iframe with new-tab fallback. GitHub Actions
plus private R2 on Cloudflare; a fixed local builder on VPS. Ready artifacts
live for 24 hours. Execution/upload is bounded to 10 minutes and the operation
to 15 minutes including provider waiting. Save/revert/unpublish retain the
preview; publication, entity/model deletion and included-media deletion
invalidate it. Retries are manual for the current saved revision. No live
editing, guest links, automatic rebuilds or preview queue.

Architecture §§3–5/10/13/14 and ADR 0033 record the selected scope before code.
The verified deltas are synchronized into the
[accepted specs](../../openspec/specs/README.md#protected-draft-preview).
The existing release-preparation change remains separate.

### PV1 deployment follow-up

**Status:** Implemented and verified locally and on the hosted Cloudflare
Worker on 2026-11-21. The change is archived and its deltas are in the
[accepted specs](../../openspec/specs/README.md#protected-draft-preview).
**Session unit:**
[`enable-opt-in-draft-preview-deployments`](../../openspec/changes/archive/2026-11-21-enable-opt-in-draft-preview-deployments/proposal.md).
The follow-up delivers explicit opt-in for the repository and generated Node
development stacks, Node VPS and the deployed Cloudflare Worker. Local Node
adds loopback HTTPS and a private preview-only runner using committed source.
The [verification record](../../openspec/changes/archive/2026-11-21-enable-opt-in-draft-preview-deployments/verification.md)
covers the shipped entry points, including hosted activation, a successful
saved-draft build through GitHub Actions and withdrawal on `test-homepage`.

## Pre-1.0 priority REL1 — Entry reference fields

Selected on 2026-11-21 after protected single-entry preview. Status:
**implemented, synchronized and archived on 2026-11-22** in [`add-entry-reference-fields`](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/proposal.md).
The owner selected one change with six ordered implementation sessions. They
share the same field identity, publication guarantees and checker on Node and
Cloudflare. The editor, import and generated-site scenarios verified those
guarantees.

| Session | Verification checkpoint |
| --- | --- |
| REL1A | Declare the scalar and its model allowlist, compose it with existing lists and verify configuration and schema evolution rules. |
| REL1B | Migrate the direct usage index and verify atomic draft and published cycle checks on SQLite and D1, including concurrent writes, staged reversal and check-only refusal when a block migration needs separate sync stages. |
| REL1C | Enforce lifecycle guards and expose permission-checked target search, direct impact and reviewed deletion through the admin API. |
| REL1D | Resolve ID selections from the complete published export and the frozen preview context, including route-less records and targets on later export pages. |
| REL1E | Exercise field selection, ordering, exact-field navigation, deleted selections and actionable publication-order errors in the editor. |
| REL1F | Verify import and retry ordering, public documentation, generated-site journeys, upgrade/rollback and final cross-runtime checks. |

The change records verification for
[field descriptors and configuration](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/verification.md#rel1a--field-descriptors-and-configuration),
[persistence and acyclic writes](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/verification.md#rel1b--persistence-and-acyclic-writes),
[removal, direct impact and admin API](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/verification.md#rel1c--removal-direct-impact-and-admin-api),
[published SDK, Astro and saved-draft preview](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/verification.md#rel1d--published-sdk-astro-and-saved-draft-preview),
[editor selection and repair](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/verification.md#rel1e--editor-and-repair-workflows),
and [import, adoption and cross-runtime verification](../../openspec/changes/archive/2026-11-22-add-entry-reference-fields/verification.md#rel1f--import-adoption-and-end-to-end-verification).

[ADR 0034](../adr/0034-acyclic-entry-reference-fields.md) records the scope and
rationale. Direct published references block withdrawal and deletion.
Draft-only uses allow deletion after a warning and acknowledgment. Editors
can prepare both halves of a reversed reference in drafts before publishing
them in dependency order. A page preview reads the published version of each
selected target. Rich-text navigation stays in the [backlog](../../backlog.md).

## 5. Owner decisions (2026-11-14)

1. The refactoring roadmap is archived; its unfinished sessions and the open
   audit findings form this roadmap.
2. Behavior-preserving work needs no delta specs (§2); behavior-touching work
   keeps the full OpenSpec gate.
3. "Write-path convergence between Node transactions and D1 batches beyond
   statement builders", deferred by the refactoring roadmap, is now selected
   as EX2.

Not sessions; each needs an ADR before work starts, because it revisits a
recorded decision:

- SQLite as the only dialect
  ([ADR 0024](../adr/0024-sqlite-dialect-capability-adapters.md)) versus Postgres
  or another host.
- Model fields stored as JSON (`fields_json`): collection filters and sorts
  scan the model twice (page and totals); measured only up to about 1,000
  entries.
- Draft and published only, without history
  ([ADR 0026](../adr/0026-code-defined-models-two-snapshots.md)), versus CE12.
- No locales; one site with global singleton counters
  ([ADR 0021](../adr/0021-single-site-static-architecture.md)).
- Model keys as foreign keys with `ON UPDATE CASCADE`: renaming a model
  rewrites every entry.

Carried over from the refactoring roadmap, not a session:

4. Run `pnpm verify:security`, `pnpm verify:cross-runtime --baseline …` and
   `pnpm verify:operations` once (refactoring roadmap owner check 8).

## Step EX1 — Test foundation

**Size:** L (four sessions). **Depends on:** RF9A–RF9B (done).

**What:** every test stays under a size ceiling and is type-checked; the
`@ts-nocheck` baseline (132 files) reaches zero and its file is deleted.

### Session EX1A — Test size ceiling (was RF9C)

The boundary checker applies the shared 1,000-physical-line shrinking baseline
to workspace `src/` production sources and tests, including type and JavaScript
tests. Non-test `src/test-support/` helpers and tests outside workspace source
roots are excluded. The eight package tests in §3 split beside their modules.
The standalone `scripts/fixtures/oauth-mcp/compat.test.mjs` stays outside the
guard and retains its existing compatibility commands.

### Session EX1B — Type core package tests (was RF9D)

Removes `@ts-nocheck` from `contracts` (27), `content` (10), `application`
(10), `server` (9), `sdk` (2) and `astro`, `mcp`, `render` (1 each), using the
RF9B fixture layer. The `db` tests (18) move to EX1C because EX2 rewrites
them.

### Session EX1C — Type `db` and platform tests (was RF9E)

The post-EX2D baseline at `41535f6e` contains 48 remaining exceptions:
`db` (18), `platform-node` (16) and `platform-cloudflare` (14). Use the
checked-out baseline as the worklist and delete it once its last entries
are retired. Verify the shared repository contracts on file-backed SQLite,
in-memory SQLite and local D1.

### Session EX1D — Type CLI, generator and app tests (was RF9F)

`cli` (21), `create-lace` (2), `apps/api` (4) and `apps/builder` (2). Retire
those entries before EX2 and keep the `db` and platform entries for EX1C.

## Step EX2 — Shared write plans

**Size:** L (four sessions). **Depends on:** EX1A.

**What:** `db` builds one ordered plan of guarded statements per write
command; Node executes it in a transaction and D1 in one guarded batch. The
existing `configurationSyncMigrationStatements` is the template. A new
command or column is written once. Behavior-preserving except where a
session says otherwise; the Node and D1 repository contract suites are the
gate. Architecture §15/§16 (ports, runtime deltas) and `data-model.md` are
updated in each session that removes a delta.

### Session EX2A — Plan executor, entries and publication

The plan type (statement, parameters, guard, expected change count, outbox
marker) and its two executors; entry create, update, delete, publish and
unpublish move to plans. A guard failure becomes a typed conflict instead of
a SQLite error-message match. The executor reports committed outbox work,
which D1's `MutationBatch.addOutbox` does today. Each
composition root passes its list query limits explicitly; application no
longer defaults to the Node limits.

### Session EX2B — Media, builds and outbox

Media writes (upload, metadata, tags, deletion request), site builds
(request, claim, completion) and outbox writes move to plans; payloads are
built once in JS, removing the D1 `json_patch` path.

### Session EX2C — Configuration synchronization

The application planner returns the portable report for operator review.
`db` compiles the revalidated operations into one final SQL plan shared by
both runtimes. The adapters execute the plan with their existing transaction
and batch boundaries. Resumable block migrations still precede the final plan.

### Session EX2D — One test store

The production `@lacecms/db/node` repository runs on fresh migrated in-memory
SQLite for `server`, `mcp` and downstream application persistence tests. The
source-only `@lacecms/test-utils/sqlite` fixture also serves the in-memory Node
contract target. The shared suite covers both production repositories on
file-backed SQLite, in-memory SQLite and local D1.

Security owns the indexed Lace `content_actor_profiles` projection and
maintains it in the same writes as provider accounts. Content reads use it
for current display names and audit roles within existing query budgets.
Security state remains authoritative for authorization.

## Step EX3 — Typed outbox events

**Size:** M (two sessions). **Depends on:** EX2B; EX3B also on EX2D.

**What:** a registry of outbox event types in `contracts` (type, Valibot
payload schema, version) and one `enqueueEvents` path used by every write
plan. Behavior-touching: delta specs for the outbox and dispatch
capabilities; architecture `data-model.md` (outbox) and `publication.md`.

### Session EX3A — Event registry and one enqueue path

`site.build.requested` and `media.delete.requested` are registry entries;
string literals in SQL, the partial index and dispatchers are generated from
or checked against the registry. Dispatchers are looked up by event type.

### Session EX3B — Use cases emit events

Use cases return the events they cause; write plans enqueue them in the same
transaction or batch. Build requests stop being a side effect of
`bumpPublicState`. Adding an event such as `entry.published` for future
webhooks is one registry entry plus the emitting use case.

## Step EX4 — Route policies and security use cases

**Size:** L (four sessions). **Depends on:** EX1A.

**What:** HTTP policies are declared on routes, authorization lives in use
cases for every resource, and handlers are typed end to end.

### Session EX4A — Route metadata

Each route declares `auth` (session, import, build, public), `bodyLimit`,
`rateLimit` and, for MCP-reachable operations, its scope. Body-limit,
rate-limit, import-allowlist and 401-challenge middleware read the metadata
instead of matching paths; MCP delegated scopes have one definition instead
of four. Each API version is a sub-application, so `/api/v2` is one mount.
The build export becomes fail-closed: a route declaring `auth: build` refuses
to register without a build-token verifier. Behavior-touching for the build
export only.

### Session EX4B — Security use cases

Build and import tokens, users, invitations, settings and account operations
move into application use cases that check permissions themselves, like
content. Routes and MCP call the same use cases; the 12 route-level checks
disappear. Architecture `security.md` is updated.

### Session EX4C — Typed handlers

`validationHook` is typed, handlers return typed responses so the Hono client
infers them, and the 29 `as never` casts in routes are removed.
Behavior-preserving.

### Session EX4D — HTTP consistency

Behavior-touching, with delta specs for the affected REST contracts:

- Entry `GET` returns the draft revision ETag that `If-Match` accepts.
  Media metadata uses its monotonic `updatedAt` tag. Unpublish uses the
  expected published snapshot ID so the command guards the observed publication.
- One opaque cursor pagination for OAuth connections, users and invitations;
  builds paginate instead of the fixed cap.
- REST and MCP parse `limit` through one shared schema.

## Step EX5 — Model kind descriptor

**Size:** S (one session). **Depends on:** EX2C.

### Session EX5A — Kind descriptor table

A descriptor per model kind in `content`, the owner of the portable vocabulary
in architecture §6. Server-side consumers access it through `domain` or their
existing allowed facade. Like the field-type capability registry, the table
defines cardinality, routing, public endpoint family, export section and admin
behavior. Collection delivery depends on the configured route. Replace the
`isSingletonKind` fallback and duplicated policy comparisons measured in §3.
Adding a kind requires a complete descriptor at compile time. Generate the
live `content_models.kind` CHECK from the table. Widening the accepted kinds
requires a separate table-rebuild migration for SQLite and D1.

## Step EX6 — Trusted client identity and production Compose ingress

**Size:** M (two independent sessions).

### Session EX6A — Preserve trusted client identity through body handling

The patched Hono `bodyLimit()` still replaces `Request` when it buffers a
streamed body. Lace associates the ingress-resolved client address with the
original request object, so downstream rate limiting and the Better Auth
sign-in wrapper can fall back to a shared `0.0.0.0` identity. Carry the
trusted identity through body handling in request-scoped context that is
independent of the `Request` object.

Verify on Node and Cloudflare that a request whose body is replaced keeps the
same identity for Lace rate limiting and Better Auth sign-in, and that two
trusted client addresses retain separate buckets. Cover caller-supplied
forwarding headers and the conservative fallback when trusted identity is
unavailable. Add regression coverage for the existing rules in
[bootstrap-user-token-abuse-controls](../../openspec/specs/bootstrap-user-token-abuse-controls/spec.md)
and keep it through EX4A.

### Session EX6B — Restrict host port bindings in production Compose

The generated production template publishes the Node API and Nginx HTTP ports
on all host interfaces. Keep the API reachable over the Compose network and
remove its default host-port publication. Bind Nginx to loopback by default for
a host TLS proxy. Document explicit ingress configuration for other proxy
topologies. Update the repository's production Compose example alongside the
generated template, and document migration for existing installs and the
supported endpoint for host-side commands and manual builds.

Verify the resolved Compose port bindings across generated site modes and
check that Nginx can still reach the API and serve the admin through the
documented ingress path. Update [deployment architecture](../architecture/deployment.md)
and the affected Compose, project generator and generated acceptance specs in
the OpenSpec change.

## Step EX7 — pnpm 12.21.0 toolchain

**Size:** S (one session). **Depends on:** RC5 publication.

### Session EX7A — Upgrade the pinned release toolchain to pnpm 12.21.0

Update the workspace `packageManager`, CI pins and cache keys, and the API and
builder Docker pins in one change. Regenerate the lockfile with `12.21.0` and
review the changed dependency and peer resolutions, including Vite's catalog
and override handling. Disposable acceptance projects use the workspace pin.
Generated projects continue to declare the minimum `engines.pnpm: ">=12"`.

Verify a frozen workspace installation, native SQLite, the packed starter and
local Worker, and the API and builder images on `linux/amd64` and `linux/arm64`.
Complete exact-artifact acceptance for the new build set before recording
`12.21.0` as the tested baseline. See [the runtime tooling policy](../../openspec/specs/runtime-tooling-minimum-policy/spec.md).

## After EX7A — CMS 1.0.0 release preparation

Local qualification verified the direct RC5 upgrade and restore on Node and
Cloudflare-local. `1.0.0` was published from `357ebbbc`. The GitHub release,
all 16 npm packages and both GHCR image indexes were verified on 2026-11-24.
[Release evidence](../../release/published-1.0.0.json)
and [historical support floor](../adr/0035-stable-rc5-upgrade-origin.md).

## CMS 1.1.0 release preparation

This session follows MP1, MP2, AC1 and the link-review fix. It selects template
`0.53.0`, preserves the `LaceClient` contract and verifies populated upgrades
and restores from published `1.0.0` on Node/SQLite and Worker/local D1. Local
qualification passed 25 saved-artifact journeys. Both migration runs per
runtime applied zero steps. Real staging and publication are owner actions.
[Verification](../../openspec/changes/archive/2026-11-24-prepare-cms-1-1-0/verification.md) ·
[Release handoff](../../openspec/changes/archive/2026-11-24-prepare-cms-1-1-0/handoff.md).

1.1.0 was published from `c09ada63`. [Publication evidence](../../release/published-1.1.0.json).

## CMS 1.2.0 release preparation

After EX8A, EX8B and BP1, Lace 1.2.0 and template 0.54.0 shipped on
2026-11-29 from `a55d9ebc`. The direct upgrade from 1.1.0 applies 0007 on
SQLite and D1. The saved artifacts passed local upgrade and isolated restore
on both runtimes. Deployment and coordinated restore on a real VPS and
remote Cloudflare remain unverified for 1.2.0.
[Publication record](../../release/published-1.2.0.json) ·
[GitHub release and assets](https://github.com/lacecms/lace/releases/tag/v1.2.0) ·
[Qualification status](../compatibility.md#120-publication-and-qualification) ·
[Dated preparation handoff](../../openspec/changes/archive/2026-11-30-prepare-cms-1-2-0/tasks.md#prepared-artifact-set).

On 2026-11-30, the [documentation reconciliation](../../openspec/changes/archive/2026-11-30-reconcile-1-2-0-upgrade-and-release-docs/proposal.md)
corrected the pre-upgrade recovery instructions and synchronized the five
affected capability specs with publication and local qualification evidence.
On 2026-12-12 the owner closed [RC5 exact-artifact acceptance](../../openspec/changes/archive/2026-12-19-stabilize-rc5-release-preparation/tasks.md)
based on the published receipt and inventory. The initial pnpm cache state
is unknown. The owner accepted the receipt for task 2.4 and waived the RC5
rerun only. The cold-cache requirement for release tooling still applies.

## Post-EX8 maintenance

On 2026-12-12 the [maintenance session](../../openspec/changes/archive/2026-12-13-harden-release-checks-and-reconcile-1-2-2/proposal.md)
reconciles the published 1.2.2 baseline, explicit manifest site selection,
release checks, operator guidance and CI, then retires this roadmap.

## CMS 1.2.2 patch preparation

The release uses template 0.56.0 and upgrades published 1.2.1 without a
new migration. It packages the Compose builder isolation, account security
fixes and admin support for imported block keys already in source history.
[Published 2026-12-04](../../release/published-1.2.2.json) from `9fe487f3`.
See [local acceptance and owner checks](../compatibility.md#122-publication-and-qualification)
and the [release runbook](../alpha-release.md).

## CMS 1.2.1 patch preparation

The release uses template 0.55.0 and upgrades published 1.2.0 without a
new migration. It includes admin workspace and publication result improvements,
build history pagination, and request-to-build diagnostics. See the
[1.2.1 publication record](../../release/published-1.2.1.json).

## Step EX8 — Coordinated backup and recovery

EX8A delivered the CLI for private, verified capture and isolated restore on
Node/Compose and remote Cloudflare. EX8B adds an opt-in Settings action and
the latest run status on both platforms. It delegates capture to EX8A
after verifying a maintenance window and keeps restore in the CLI.
[EX8B change](../../openspec/changes/archive/2026-11-28-ex08b-admin-backup-create/proposal.md) ·
[ADR 0036](../adr/0036-managed-backup-coordination.md)

## 6. Progress log

Each row links to the change and its decisions and verification. Archived
changes also preserve their synchronized deltas. Dates refer to the final
recorded event.

| Date | Session | Change | Status |
| --- | --- | --- | --- |
| 2026-11-30 | Maintenance after EX3 | [Correlate content mutations and builds](../../openspec/changes/archive/2026-11-30-correlate-content-mutations-and-builds/tasks.md) | Node/SQLite and Worker/local D1 request IDs lead to the exact successful or failed build. Group admission leads to the stored group receipt and closure summary. [Local operations evidence](../verification.md#publication-and-build-correlation). |
| 2026-11-28 | BP1D | [Collection publication in Chromium](../verification.md#bp1d-collection-publication-in-chromium) | BP1 archived with five specs synchronized. Verified mixed results after tab closure, a reviewed single-row retry and both covering builds on Node/SQLite and local Worker/D1. |
| 2026-11-28 | BP1C | [Cloudflare Queue delivery](../verification.md#bp1c-publication-groups-on-local-d1) | Verified both local Worker entry points, lost and duplicate delivery, backup drain and the complete D1 recovery cron. |
| 2026-11-28 | BP1B | [Collection publication groups](../../openspec/changes/archive/2026-11-28-add-collection-bulk-publication/tasks.md) | Verified session-only admission, replay and paged results, restarts of the compiled Node dev and VPS dispatcher processes, media progress, overlapping selections and account removal on file-backed SQLite. |
| 2026-11-28 | BP1A | [Collection publication groups](../../openspec/changes/archive/2026-11-28-add-collection-bulk-publication/tasks.md) | Verified migration 0007, fenced item publication, dependency recovery and atomic build closure on file-backed SQLite, in-memory SQLite and local D1. BP1B–BP1D remain open. |
| 2026-11-28 | EX8B | [Admin backup creation](../../openspec/changes/archive/2026-11-28-ex08b-admin-backup-create/proposal.md) | done. Five specs synchronized. [Local verification](../verification.md#admin-initiated-backup) passed. The [real-account Cloudflare drill](../cloudflare-deployment-handoff.md#rehearse-admin-initiated-capture-on-disposable-resources) remains pending until after the next CMS release. |
| 2026-11-25 | EX8A | [Backup and restore CLI](../../openspec/changes/archive/2026-11-25-ex08a-backup-restore-cli/proposal.md) | done. Archived with its operational CLI spec synchronized. [Verification](../verification.md#backup-cli) distinguishes Compose, controlled Cloudflare and real-account coverage. |
| 2026-11-24 | MP1 | [Admin media performance](../../openspec/changes/archive/2026-11-24-add-admin-media-thumbnails/verification.md) | done. Chromium verified five 24-item batches on Node and local Worker. The first batch transferred 0.54 MiB, and a fresh runtime read persisted derivatives without reopening originals. The isolated real Images binding produced static WebP for all seven representative inputs. |
| 2026-11-24 | MP2 | [Published Astro image placeholders](../../openspec/changes/archive/2026-11-24-use-media-thumbnails-for-astro-placeholders/verification.md) | done. Node and local Worker passed build-token and publication eligibility checks. The reference and packed starter builds revalidated cached blur. Chromium painted the inline blur before the responsive asset arrived and kept the image bounds stable. |
| 2026-11-24 | AC1 | [Direct admin account creation](../../openspec/changes/archive/2026-11-24-add-admin-user-creation/tasks.md) | done. Node/SQLite and local D1 passed the account lifecycle and administrator guard checks. Chromium verified first sign-in and invitation flows with email disabled and with an accepting test provider. Five specs synchronized. |
| 2026-11-22 | CMS 1.0.0 | [RC5 upgrade and release qualification](../../openspec/changes/archive/2026-11-24-prepare-cms-1-0-0/verification.md) | Published. Local qualification is recorded in the change. |
| 2026-11-22 | EX7A | [pnpm release toolchain](../../openspec/changes/archive/2026-11-22-ex07a-upgrade-pnpm-toolchain/verification.md) | done. Verified the frozen install, native SQLite, packed starter and local Worker with pnpm 12.21.0. Both Linux platforms passed API and builder smoke checks. Full acceptance on linux/arm64 matched the 16 tarballs and host images from revision `0f8f8be0`. |
| 2026-11-22 | EX5A | [Model kind descriptors](../../openspec/changes/archive/2026-11-22-ex05a-model-kind-descriptors/) | done. Synchronized both specs after verification on both Node SQLite modes and local D1. The [comparison inventory and verification](#ex5a-model-kind-comparisons) record the results. |
| 2026-11-16 | EX4D | [HTTP consistency](../../openspec/changes/archive/2026-11-16-ex04d-http-consistency/) | done. Verified entry tags and protected cursor pages through Node/SQLite and Worker/local D1, 105-build traversal on both SQLite modes and local D1, and continuation recovery and refresh in Admin. OpenAPI, docs, typecheck, lint, format and strict OpenSpec validation passed. |
| 2026-11-16 | EX4C | [Typed handlers](../../openspec/changes/archive/2026-11-16-ex04c-typed-handlers/) | done. Production route `as never` casts fell from 24 after EX4B to zero, and the shared hook cast was removed. Hono client types passed against source and emitted declarations. The server suite, shared Node/SQLite and Worker/local D1 HTTP tests, and OpenAPI comparison passed. |
| 2026-11-16 | EX4B | [Security use cases](../../openspec/changes/archive/2026-11-16-ex04b-security-use-cases/) | done. Application use cases authorize account, user, token, settings, and build operations. Removed twelve route-level helper calls and the inline build-site permission check. Node/SQLite and Worker/local D1, the shared HTTP security scenarios, OpenAPI comparison, and MCP compatibility passed. |
| 2026-11-16 | EX4A | [Route metadata](../../openspec/changes/archive/2026-11-16-ex04a-route-metadata/) | done. The v1 mount uses declared body, credential and rate-limit policies and shares delegated scopes with MCP. Build export registers only with a verifier. Node/SQLite, Worker/local D1, the security boundary and MCP compatibility suites passed, and the checked-in OpenAPI matches the full composition. |
| 2026-11-16 | EX3B | [Use cases emit events](../../openspec/changes/archive/2026-11-16-ex03b-use-cases-emit-events/) | done. Nine producer paths supply explicit event requests: publish, unpublish, published deletion, media metadata, media deletion and retry, manual build and retry, and final configuration sync. The combined public-state/enqueue helper was removed; every production event insert remains in the shared enqueue compiler. |
| 2026-11-16 | EX3A | [Event registry and one enqueue path](../../openspec/changes/archive/2026-11-16-ex03a-event-registry-and-enqueue/) | done. Two version 1 event descriptors in one registry. Hardcoded event identities in live SQL and the Drizzle predicate fell from eight to zero, excluding historical migrations. Two insert owners became one shared enqueue compiler. Verified both SQLite modes, local D1, Worker wake-ups, and mixed dispatch with invalid work within the D1 budgets. |
| 2026-11-16 | EX1C | [Type db and platform tests](../../openspec/changes/archive/2026-11-16-ex01c-type-db-and-platform-tests/) | done: workspace test typecheck exceptions fell from 48 to 0; removed the empty baseline. Verified DB, Node and Cloudflare suites, including both SQLite repository modes and local D1 contracts. |
| 2026-11-16 | EX2D | [One test store](../../openspec/changes/archive/2026-11-16-ex02d-one-test-store/) | done. Content repositories fell from three to two, with the same contract suite on file-backed SQLite, in-memory SQLite and local D1. Removed 1,671 lines of the JavaScript content store and reduced direct content-to-provider SQL reads from seven to zero. Verified actor attribution and existing D1 statement, bind and batch limits. |
| 2026-11-15 | EX2C | [Shared configuration synchronization write plan](../../openspec/changes/archive/2026-11-15-ex02c-shared-write-plans-configuration-sync/) | done. Node/D1 write SQL counts 48/58 → 39/50 and shared `db` count 111 → 116 using the §3 counting pattern. Repository modules remain 9/11. The Node and D1 sync modules shrink from 400/498 to 214/333 lines. Local D1 applies 34 model creates in one 40-statement batch, with 13 binds at most and 42 queries including revalidation. The migration test confirms whole-unit packing, published-before-draft splitting and one final build request after resume. |
| 2026-11-15 | EX2B | [Shared media, build and outbox write plans](../../openspec/changes/archive/2026-11-15-ex02b-shared-write-plans-media-builds-outbox/) | done: Node/D1 write SQL counts 79/84 → 48/58; shared `db` count 88 → 111 using the same §3 counting pattern. Runtime repository modules remain 9/11; five shared plan modules cover media creation and edits, deletion, generic outbox, build claims and build transitions. Mixed scheduled dispatch of five media deletions, five provider checks and one build stays within 50 D1 queries. |
| 2026-11-15 | EX2A | [Shared entry write plans](../../openspec/changes/archive/2026-11-15-ex02a-shared-write-plans-entries/) | done: Node/D1 write SQL counts 97/99 → 79/84; shared `db` count 88 (the §3 baseline records 60; the same current counting pattern finds 63 at that commit). Runtime repository modules 8/10 → 9/11 with the two executors; entry-command modules 488/659 → 241/262 lines. Five entry commands now share plans, and application compositions require explicit list limits. |
| 2026-11-15 | EX1D | [Type CLI, generator and app tests](../../openspec/changes/archive/2026-11-15-ex01d-type-cli-generator-and-app-tests/) | done: restored typechecking for 29 source test files and retained the remaining baseline |
| 2026-11-15 | EX1B | [Type core package tests](../../openspec/changes/archive/2026-11-15-ex01b-type-core-package-tests/) | done: restored typechecking for the eight core packages and verified their tests, typechecks and public declarations. |
| 2026-11-15 | EX1A | [Test size ceiling](../../openspec/changes/archive/2026-11-15-ex01a-test-size-ceiling/) | done: workspace test files above 1,000 lines fell from 8 to 0; standalone OAuth/MCP fixture remains outside the guard |
| 2026-11-15 | EX6A | [Preserve trusted client identity](../../openspec/changes/archive/2026-11-15-ex06a-preserve-trusted-client-identity/) | done: request identity survives body replacement on Node and Worker |
| 2026-11-15 | EX6B | [Restrict production Compose ingress](../../openspec/changes/archive/2026-11-15-ex06b-restrict-production-compose-ingress/) | done: production reaches the private API through loopback Nginx; development retains a separate loopback API port |

### EX5A model kind comparisons

The §3 baseline recorded 32 files on 2026-11-14. A fresh inventory of
production source under `packages/*/src` and `apps/admin/src` counted
41 files at the start of EX5A. It counted equality checks against the
three kind literals, matching switch cases, and SQL predicates with literal
kind values. The scope excludes tests, test helpers, the test-utils package
and historical migrations. The same search after implementation counts
25 TypeScript comparisons in 9 files (down from 113) and zero literal kind
predicates in live SQL (down from 12).

The remaining literal comparisons narrow discriminated model shapes in
configuration validation, projections, list metadata and path access, or choose
model groupings and labels in the admin. Dynamic identity checks still compare
configured kinds with stored or submitted kinds, guard sync writes, and match
admin models to their display groups.

All 171 shared repository contracts passed on each of file-backed Node SQLite,
in-memory Node SQLite and local D1. The focused domain, configuration, REST,
admin and CLI import suites passed, including the shipped import schema and
package entry points. Drizzle schema verification and the OpenAPI comparison
passed against the checked-in artifacts. `pnpm typecheck`, `pnpm lint`,
`pnpm format:check`, strict validation of EX5A and `pnpm spec:validate` passed.
