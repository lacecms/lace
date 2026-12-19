## Context

See [the proposal](proposal.md) and [SP5](../../../../docs/archive/scheduled-publication-roadmap.md#sp5). The entry page already owns the active entry, session permissions and mutation locks. `useDraftEditor` reconciles entry reads against the form baseline. `PublishEntryDialog` currently confirms immediate publication and `EntryPublicationDetails` tracks the latest build requested from this editor. An SP3 schedule is a separate private resource. Its opaque version can change while the draft revision stays fixed, and publication can finish in a different session.

## Goals / Non-Goals

- Keep schedule state, local edits, the live snapshot and build evidence independently verifiable. Use the same private API and user experience on both runtimes.
- Reuse Admin's existing boundaries, dialogs and query cache. Leave the entry DTO, content form schema, lifecycle commands, server transactions and deployment settings unchanged. No list request, route, new global store or durable client retry queue.

## Decisions

### 1. Read the appointment independently

Extend `apps/admin/src/shared/api` with typed entry GET, PUT and DELETE methods, using the existing authenticated transport, encoded entry ID, `@lacecms/contracts` schedule schemas and error mapping. Give the entry schedule its own query key. Keep it out of the draft form and entry cache so a failed read cannot reset a form or imply absence. Use the app testing client's default unscheduled response and explicit fixtures for other states.

Compose the query and command lifecycle in a dedicated `pages/entry` hook. Enable reads for the active entry with `content:read`. Scope query results, open reviews and attempts to the current session and entry. Cancel obsolete reads before installing a mutation response, ignore late completions after navigation or account changes and revalidate after settlement. Opaque versions support equality only. Never infer freshness from lexical ordering.

Read on entry and review open, focus and return to visibility. In a visible editor use one non-overlapping periodic read per minute, including when another publisher could add an appointment. Stop periodic reads while hidden, offline, unauthorized, unmounted or after a failed read until recovery. Resume on an applicable refresh or explicit retry. Keep build polling separate. Invalidate the schedule after save, revert, publish and unpublish, evict on Trash and load a copy under its own ID. Let the server report automatic cancellations. Never send a compensating DELETE.

When a changed result can affect live status, refresh the entry and relevant lists. Use existing reconciliation for clean adoption and dirty conflicts, including unfinished field input. If a newer draft conflicts, retain the baseline and use validated publication metadata separately for live display. A schedule receipt cannot supply a live snapshot. Avoid repeated invalidation for an unchanged result.

### 2. Integrate with the current publication controls

Extend `features/publish-entry` through its public index. Keep scheduling components and local-time helpers inside that slice, use existing token-based controls and Radix dialogs, and compose with `EntryPublicationDetails` through the page. Pass pending context to the existing revert confirmation through its owner. No feature-to-feature imports. Keep component tests adjacent and split helpers before reaching the source limit.

Ordinary Publish always opens in immediate mode. Change time can open the same dialog directly in schedule mode. A dirty writer can inspect the appointment, close to save separately or cancel the appointment. Only a clean reviewed revision can start a new PUT. This avoids an implicit save and an authorization decision about an unseen revision. Show a persistent warning by Save, including for shortcut users, and explain the consequences in revert and applicable lifecycle confirmations. Keep the existing discard and link-impact reviews.

Use the current permission set, independent of the scheduler's identity. Recheck it at submission and retry. Remove obsolete controls and clear consent when permissions change. Only 401 invokes session recovery. A 403 reports denial locally without reloading the session or redirecting. Preserve the existing dirty-leave guard. Keep schedule errors within the editor and use accessible status messages and safe request IDs. Never log review input, command keys or private responses.

### 3. Resolve a local minute explicitly

Use browser-local calendar components and the resolved time zone. Keep the raw date and time separate from UTC until review. Validate calendar fields before conversion. For a complete local minute, form a nominal UTC value from its components. Enumerate plausible minute offsets within ±14 hours, derive candidate instants and keep only those that round-trip to the exact local components with the corresponding offset. Use native date component comparisons for this bounded check and format only matching instants with Intl. This handles fractional offsets and non-hour transitions without a new dependency. A single local Date constructor can silently normalize a gap or choose the first repeated minute.

For zero matches show an error. For multiple matches present each offset and corresponding instant with no default. Show the selected local date, time, zone, offset and human-readable UTC equivalent. Capture the canonical UTC value for submission once. A changed time, offset, zone, draft revision or schedule observation invalidates the relevant review. Format stored instants afresh for the viewing zone. Keep any seconds supplied by other clients visible when significant.

Use the latest server `now` plus elapsed monotonic time for feedback about future or overdue work. Refresh on resume and handle server rejection at the boundary. Device wall-clock skew must never decide admission or trigger publication.

### 4. Separate a review from a submitted command

Bind a new review to the entry, actor, observed schedule version and, for PUT, saved revision, resolved instant and explicit consent. Use a fresh ULID in `Idempotency-Key` per confirmed command. PUT sends `expectedRevision` in the body alongside `expectedVersion`, `requestedAt` and `acknowledgeLatest: true`. DELETE sends only the pending `expectedVersion`. This preserves cancellation during a pause and avoids coupling it to the draft revision. Participate in the editor busy lock, including the save shortcut. Keep immediate publish retries independent.

Retain the exact submitted command in mounted entry state across dialog dismissal and background reads if the response is lost, malformed on success or otherwise inconclusive. Offer explicit retry with the same key and payload, even if the time has passed or intake has since paused. Do not silently retry or rebuild that command from current inputs. A validated success may already contain a result. A definite rejection retires the attempt. For 409 refresh both observations and require fresh review. For 422 identify the time, consent or saved-candidate problem without guessing field paths. For unavailable intake refresh availability and preserve cancellation. A missing target cannot be treated as an empty appointment. After unmount, a fresh read recovers durable state.

### 5. Show the receipt independently of local dispatch

Reuse `coveringBuildState` and the existing Builds link for a published receipt's `targetVersion`. Keep any local publish or unpublish dispatch status separate. Adapt the presentation of missing history to avoid guessing a dispatch outcome. A failed build leaves a published receipt intact. Other receipt variants lack a target and must never borrow a build from a different action. Render finite reason codes as plain language and announce meaningful transitions without repeating announcements on each clock refresh.

## Risks / Trade-offs

- A writer can save between a concurrent schedule change and the next read → show the last known warning, mark stale data and reconcile on focus and after writes. The server remains authoritative.
- Keyboard focus can disappear when a successful action removes its trigger → return focus to the trigger when present, otherwise to the publication section. Test both outcomes and failed review focus.
- A lost acknowledgement can precede a replacement or execution → test exact replay, stale conflicts and delayed reads with controlled responses and clocks.

## Migration Plan

Ship Admin with the matching SP3 API and SP4 runtime. No schema, migration, configuration or API change is required. Intake remains operator-controlled. Reverting the Admin assets leaves durable work active. Operators can use the existing [pause and restore guidance](../../../../apps/docs/src/content/docs/en/latest/operations/index.md#enable-scheduled-publication) to inspect outstanding work before removing management access.
