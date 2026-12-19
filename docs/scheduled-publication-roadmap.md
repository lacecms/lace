# Scheduled publication roadmap

Selected 2026-12-18. This roadmap owns session boundaries, delivery order and
the agreed product decisions for one-time scheduled publication in Lace.
[Architecture](architecture/README.md) governs scope, [accepted specs](../openspec/specs/)
govern current behavior and each active OpenSpec change owns its proposed delta.
[ADR 0037](adr/0037-scheduled-publication.md) amends architecture §3 for one-time
publication of the latest saved draft.

## Delivery order

| Session | OpenSpec change | Depends on | Status | Exit criterion |
| --- | --- | --- | --- | --- |
| [SP1](#sp1) | [add-scheduled-publication](../openspec/changes/archive/2026-12-18-add-scheduled-publication/proposal.md) | — | Archived | Both stores persist and retrieve schedule metadata without public effects. |
| [SP2](#sp2) | [add-scheduled-publication-use-cases](../openspec/changes/archive/2026-12-19-add-scheduled-publication-use-cases/proposal.md) | SP1 | Archived | A controlled clock and competing writers demonstrate one safe publication. |
| [SP3](#sp3) | [add-publication-schedule-api](../openspec/changes/archive/2026-12-19-add-publication-schedule-api/proposal.md) | SP2 | Archived | Session clients can manage and list schedules against both stores. |
| [SP4](#sp4) | [add-scheduled-publication-runtime](../openspec/changes/archive/2026-12-19-add-scheduled-publication-runtime/proposal.md) | SP2 | Archived | Both deployments run due work without a client and recover after interruption. |
| [SP5](#sp5) | [add-publication-schedule-editor](../openspec/changes/archive/2026-12-19-add-publication-schedule-editor/proposal.md) | SP3 | Archived | Readers see the appointment and publishers can manage it in the editor. |
| [SP6](#sp6) | [add-publication-schedule-overview](../openspec/changes/archive/2026-12-19-add-publication-schedule-overview/proposal.md) | SP4, SP5 | Archived | Library views, real browser journeys and operator guidance pass on both runtimes. |

Work in numbered order by default. SP3 and SP4 share the SP2 processor contract.
SP5 can use controlled API responses before runtime delivery is enabled. SP6
verifies the integrated feature. Leave production scheduling intake unavailable
until the corresponding executor is configured and the deployment is ready.

Use one just-in-time proposal per session under [AGENTS.md](../AGENTS.md).
SP1–SP6 are archived.
Update each row and its link on proposal and archive. Apply and archive require separate explicit requests. Each session
includes focused tests, documentation for the behavior it introduces, root
typecheck, Oxlint and Oxfmt checks and strict validation of that change. Record
external checks separately in [verification](verification.md#outstanding-verification).
The tables below carry forward the original 34 scenarios for the later proposals.

## Product decisions

- One appointment per active page, collection entry (including route-less records)
  or global. Store only metadata and the latest result in a separate table.
  Scheduling another release replaces that result. Keep one mutable draft and
  at most one independent published snapshot.
- Every authenticated content reader sees when the entry is scheduled. Any
  browser user with `content:publish` may schedule, replace or cancel it,
  including an appointment made by another publisher. The last scheduler
  authorizes execution. Preserve the draft author's attribution separately.
- Release the latest saved draft at execution, including later changes from
  editors, imports and MCP. Unsaved browser edits stay private. Explain this
  consequence before confirmation and warn writers on scheduled entries.
- The requested instant is the earliest permitted publication time. After
  downtime, run at the first opportunity using changes saved even after the
  deadline. Successful CMS publication is distinct from site deployment.
- Keep immediate publish and reviewed collection groups. Exclude recurring
  runs, automatic unpublication, scheduled groups, a calendar, notifications,
  revision history and new delegated operations.

## SP1

**Architecture, persistence and portable contracts.** Adopt the narrow scope
decision in an ADR and update architecture §§3, 4.4, 9–10 and 15–16 as needed.
Define the storage contract, generate the next shared forward migration after
0008, and cover one row per entry, terminal result replacement, command identity,
lease and retry metadata, and indexed scans. Keep delivery and public interfaces
out of this session.

**Verify** fresh and populated SQLite and local D1 databases, repeat migration,
concurrent version checks, inactive entry filtering, cascade on permanent
removal and unchanged draft, public version, previews, routes and outbox.
The [SP1 design](../openspec/changes/archive/2026-12-18-add-scheduled-publication/design.md)
records the design rationale. The accepted [scheduled publication spec](../openspec/specs/scheduled-publication/spec.md)
defines the storage contract.

**[Storage verification, 2026-12-18](../openspec/changes/archive/2026-12-18-add-scheduled-publication/verification.md).** Fresh and populated 0008 fixtures on
SQLite and local D1 advanced to [0009](database-migrations.md#scheduled-publication-metadata)
and retained seeded work on repeat. Shared contracts covered active membership,
competing writers, detached reads, four indexed orders, rollback, physical
deletion and preservation of public and preview data. No intake or executor
is enabled in SP1.

## SP2

**Application commands and atomic publication.** Implement management,
replay and a portable processor under the existing
[publication rules](architecture/publication.md). Validate the saved draft at
admission, including its observed revision, without reserving the route. Require
a future instant and explicit consent. Recheck the scheduling account's current
authority at commit independently of session expiry. A replacement transfers
authority. Reject an absent, disabled or demoted scheduler.

Claim a pending, due row for 60 seconds with a new lease generation. Re-read
the latest draft and configuration and use standalone projection, media,
reference, link and route checks. Guard both success and failure by the current
appointment, lease and validated revision. A concurrent save invalidates stale
validation. Re-read on the next bounded attempt. Allow five claims including
interruptions, backing off for 1, 2, 4 and 8 minutes after transient failures
or revision races. Settle exhausted work once storage is available. Reconcile
uncertain commits before retrying. Permanent failures require fresh action.

Commit the new snapshot, preview invalidation, projections, public version,
ordinary build enqueue or coalescing and outcome together. Already current
requires no build. Manual, grouped, import or MCP publication, unpublication
and Trash moves cancel pending work atomically on success. Reverts and saves
retain it. Failed writes, replays and skipped bulk rows leave it intact.
Duplicate and restore never copy or revive an appointment.

**Verify** the following cases through shared SQLite and D1 fixtures, including
draft-only and grouped Trash and failures at the last statement.

| Scenario | When | Expected result |
| --- | --- | --- |
| Different writers finish a draft | an administrator schedules revision 4, an editor saves revision 5, a draft-only integration saves revision 6 and the browser has further unsaved edits | the due publication uses revision 6 under the scheduling administrator's authority and excludes the local edits |
| An administrator loses permission | the scheduling account is missing, disabled or demoted before the publication commits | no publication occurs, the appointment fails for lost authority and later account recovery does not reactivate it |
| The latest draft cannot be published | a later draft violates required-field rules, its route is taken or a delivered dependency is unavailable | the attempt fails with the applicable diagnostic, no older draft is substituted and a correction needs a new appointment or immediate publication |
| An unchanged global is already current | a due global has the same revision as its publication | the result is already current with no snapshot replacement, preview invalidation, version increment or build |
| Publishing ahead of time | a grouped publication commits a new revision before the scheduled run | the future appointment is cancelled, the group retains its own build obligation and later edits remain drafts |
| Unpublishing or restoring | a scheduled entry is successfully unpublished or moved to Trash and restored | its former appointment cannot make it public again |
| Reverting a scheduled draft | a writer reverts a draft and saves further changes before execution | the same appointment remains pending for the newest saved revision |
| Failure at completion | persistence fails while recording success after the snapshot and build statements | all public changes, preview invalidation and build work roll back and a later attempt can complete exactly once |
| Draft changes during validation | a new revision commits before the processor records success or validation failure for the previous revision | the older candidate can neither publish nor fail the schedule and a remaining attempt loads the newer revision |
| A stale processor resumes | another process has cancelled, replaced or reclaimed a pending appointment | the old holder cannot write an outcome, alter the successor or change content |
| Duplicate delivery after success | the processor stops after committing a routed or route-less publication and delivery repeats | the stored result remains stable with one public version increment and one logical build request |
| Trash rollback | a move fails after schedule cancellation inside the write | both entry membership and the pending appointment retain their original values |
| Build fails after publication | the deployment fails after a successful publication | the schedule remains published with its original receipt and no repeat publication occurs |

**[SP2 verification](../openspec/changes/archive/2026-12-19-add-scheduled-publication-use-cases/verification.md).**
Application commands and the single-appointment processor passed local SQLite
and D1 contracts. SP2 left production intake and automatic processing disabled.
The Trash retry and purge fixture reached 50 D1 statements. SP4 must account
for this path when adding discovery.

## SP3

**Entry and list REST API.** Update architecture §§12 and 14. Use strict
Valibot schemas, Hono policies and generated OpenAPI. Require a browser session,
no-store responses and origin checks on writes. Deny delegated credentials.
Use `/api/v1/admin/entries/{entryId}/publication-schedule` for one entry.

| Operation | Permission | Contract |
| --- | --- | --- |
| GET | `content:read` | Server time, availability, opaque version or null, current schedule or result. |
| PUT | `content:publish` | Observed version (null for creation), draft revision or matching strong If-Match, UTC instant, acknowledgement. |
| DELETE | `content:publish` | Observed pending version. Return the cancelled result. |

Return 200 with committed state. Use 404 for absent or inactive entries, 409
for conflicts, 422 for invalid input and 503 for unavailable intake. Allow reads
and cancellation during intake pause. Keep the existing draft ETag independent.
Bind each Idempotency-Key to actor, entry and canonical input. After authorization
and shape validation replay the last identical command with current state even
after the requested time passes. Conflicting reuse fails. Older requests cannot
overwrite a newer version.

Serve bounded `GET /api/v1/admin/publication-schedules` pages to content readers.
Join active entries, schedule metadata, saved titles, model labels and actor
profiles. Order pending by requested time ascending and results by completion
time descending, with schedule ID breaking ties. Bind opaque cursors to the view
and reject mismatches with 422. Never expose schedules in public reads or exports.

**Verify** both backends, equal times across page boundaries, inactive entries,
stale cursors, strict DTOs and `pnpm openapi:check`. Exercise enabled admission
with the controlled SP2 processor while production intake remains unavailable.

| Scenario | When | Expected result |
| --- | --- | --- |
| An administrator schedules a replacement for live content | an administrator confirms a valid saved draft for a future instant | the committed schedule is available after reload and public reads and build export still contain the prior publication |
| A request cannot be admitted | a caller supplies a past or current instant, an invalid draft, conflicting header and body revisions or no latest-draft acknowledgement | the API returns 422 without replacing existing work or changing content |
| Credentials are constrained | an editor or viewer attempts a mutation, a bearer client attempts a read or write, or a mutation comes from an untrusted origin | the request fails authorization or authentication without a side effect or disclosure of schedule details |
| Two tabs race | administrators move the same appointment to different times using the same observed version | only one succeeds and the other receives 409 and can reload the winning appointment |
| The original acknowledgement was lost | an accepted PUT is retried after execution or a newer cancellation | it returns the current result or a stale conflict and never recreates the appointment |
| Cancellation loses the race | the scheduled publication commits before a cancellation | cancellation returns 409 and the result identifies the completed publication without unpublishing it |

**[SP3 verification](../openspec/changes/archive/2026-12-19-add-publication-schedule-api/verification.md).**
Session-based schedule management and listing passed on Node SQLite and local D1.
Authenticated D1 list reads used three statements per page, including continuations.
At the end of SP3, production intake was still paused.

## SP4

**Background execution and recovery.** Compose the processor in Node development
and VPS with one claim per poll, at least one check per minute while idle and
shutdown drain. On the Worker use the existing minute trigger and
`PUBLICATION_QUEUE`. Rotate up to four due IDs in one indexed statement,
delaying the next notification by 60 seconds independently of claim eligibility.
Send a distinct versioned message with only the schedule ID. Process one per
invocation with normal post-commit dispatch. Preserve group and Trash deliveries.

The [mixed cron fixture](verification.md#bp1c-publication-groups-on-local-d1)
has reached 49 statements. Measure the combined cron, maximum candidate,
management calls, consumer including post-commit work and rollback with retry.
Respect 50 statements per invocation, 40 per mutation batch and 100 binds per
statement. Keep discovery separate from publication. Log sanitized correlation,
age, retries, terminal reason and target version.

**Verify** restart on file-backed SQLite, local D1 delivery and loss, backup
write permits, processing and intake pauses, shutdown and ordinary publication
without Queue configuration. Document runtime setup and recovery under §§16,
21–22. Review restored work while paused, using a read-only operator query
before the overview ships.

| Scenario | When | Expected result |
| --- | --- | --- |
| Delayed worker | a 09:00 appointment is delayed by downtime, a revision is saved at 09:03 and processing resumes at 09:05 | the 09:03 revision is considered for publication at recovery and the actual completion time is recorded separately |
| Delivery or claim is lost | a notification is lost or a processor stops after claiming work and its lease expires | later server-side processing can finish the same appointment without another browser request |
| Recovery starts paused | a restored installation has overdue work and processing is paused | administrators can inspect and cancel it before execution resumes and cancelled appointments stay inactive |
| Worker delivery is unavailable | the publication Queue is missing | the Worker reports unavailable admission, preserves existing schedules and still allows immediate publication |

**[SP4 verification](../openspec/changes/archive/2026-12-19-add-scheduled-publication-runtime/verification.md).**
Node development and the VPS dispatcher recovered interrupted work on SQLite.
Engine and generated Workers processed appointments through a local Queue.
The maximum delivery, mixed minute and Trash retry each reached 50 D1
statements. Processing and intake default to off. Follow the
[activation and restore guide](../apps/docs/src/content/docs/en/latest/operations/index.md#enable-scheduled-publication)
before enabling them.

## SP5

**Editor.** Extend the existing publish dialog, keeping immediate publication
as default and preserving Save and publish. Require a clean saved draft to
schedule or replace. Show local date, minute, zone and date-specific UTC
offset. Convert once to UTC. Reject missing local times and require a choice
of offset for repeated minutes. Explain latest-draft consent, delayed execution,
provisional routes, global reach and build timing.

Keep the live badge separate from Scheduled. Show local time, scheduling actor,
waiting status for overdue runs and the last result with a covering build link.
Warn writers before saving or reverting. Allow authorized users to change time
or cancel without losing local edits. Refresh on open, focus, lifecycle changes
and bounded polling. Retry ambiguous requests with the original input and key.
Require fresh review after a conflict.

**Verify** role changes, inaccessible intake, skewed clocks, keyboard operation,
focus, dirty-state preservation and the following editor cases.

| Scenario | When | Expected result |
| --- | --- | --- |
| Local clocks change | the chosen local time falls in a daylight-saving gap or occurs twice | the dialog rejects the missing time or requires choosing a specific offset for the repeated time and confirms the resulting instant |
| Unsaved changes | an administrator opens scheduling on a dirty form | the editor prompts for a separate save before confirmation and sends no schedule request until a saved revision can be reviewed |
| A global is scheduled | an administrator schedules a global | the dialog describes the effect on pages that use it and displays no invented path |
| A viewer opens a scheduled update | a viewer opens an already published page scheduled for a later update | the page shows its live status and the scheduled date and time together without management actions |
| A second publisher takes over | another user with content:publish opens a scheduled collection entry | they can reschedule or cancel the appointment regardless of who created it |
| An editor can contribute but cannot manage | an editor opens a scheduled entry | they see that later saves can be published, with no schedule, reschedule, cancellation or publish control |
| An administrator returns after a delayed run | the administrator reopens the entry after completion from a different time zone | the card shows the same requested instant in local time, actual outcome and applicable build link without changing the saved appointment |
| Cancellation conflicts with a replacement | the administrator attempts cancellation from an outdated screen containing unsaved edits | the editor reports the conflict, preserves the edits and requires review of the new appointment before another cancellation |

## SP6

**Library, acceptance and delivery.** Add a protected `/schedule` route after
Builds in Library on desktop and mobile. Use `content:read` for both navigation
and route. Scheduled lists overdue work first, followed by upcoming entries.
Results shows Published, Already current, Cancelled and Failed separately.
Display requested local time, scheduler, title and model. Include completion
time and actual revision where applicable. Open the existing editor to manage
a row. Keep the tab in the URL and cursors in query state. Refresh without
duplicates, offer restart for stale continuations and clear state on sign-out.

| Scenario | When | Expected result |
| --- | --- | --- |
| A viewer checks the entire site | a viewer opens Schedule with an overdue collection entry, a scheduled page and a later scheduled global | all three are reachable in time order and the viewer can open each entry without any management controls |
| Publication completes before deployment | scheduled publication commits while the build remains pending | on refresh the entry leaves Scheduled and appears in Results as Published with its actual time and revision, independently of deployment status |
| A follow-up release is scheduled | a publisher schedules another release of the same active entry | the previous outcome is replaced by one pending appointment and the current public version remains unchanged |

**Verify** with a controlled-clock Chromium journey on Node SQLite and Worker
D1. Schedule, close the tab, edit as another writer, observe unchanged public
output until due, execute once, reopen and check Results, revision, receipt
and actual Astro HTML. Cover accessibility, mobile layouts, invalid drafts,
authority loss, cancellation, build failure and subsequent rescheduling.

Complete the editing, automation, API and deployment guides and run
`pnpm docs:check`. Verify coordinated backup, writer drain, migration,
matching API, consumer and Admin, Worker delivery and admission configuration.
Start restored installations paused and reconcile appointments before resuming.
For rollback, pause intake and execution, drain claims and reconcile writes.
Prefer forward correction or restore matching pre-change stores and binaries
then rebuild. Preserve historical upgrade instructions and operator-owned
Wrangler settings. Keep external deployment checks distinct from local results.

**[SP6 verification](../openspec/changes/archive/2026-12-19-add-publication-schedule-overview/verification.md).**
The Schedule overview, closed-tab Chromium journeys, Astro output and
paused restore drills passed on both local runtimes. Target deployment
and recovery checks remain in [verification](verification.md#scheduled-publication).
