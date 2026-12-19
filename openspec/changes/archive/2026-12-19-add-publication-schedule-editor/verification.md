# SP5 editor verification

The Admin tests mount the entry route in jsdom with controlled client responses. Transport tests use the shared contract parser and a fetch stub. Clock tests control the viewing zone, server sample and elapsed time. The checks cover the editor on the shared session API. Real Node and Cloudflare browser journeys, the Library overview and served Astro delivery remain in [SP6](../../../../docs/archive/scheduled-publication-roadmap.md#sp6).

## Roadmap cases

| [SP5 case](../../../../docs/archive/scheduled-publication-roadmap.md#sp5) | Evidence |
| --- | --- |
| Local clocks change | `schedule-time`, `ReleaseMinute` and `EntryScheduleReview` reject New York’s 14 March 2027 gap and offer both 7 November offsets without a default. `EntryScheduleCommands` sends 06:30 UTC for the second 01:30. Changing the selection, zone, revision or version clears consent. |
| Unsaved changes | `EntryScheduleReview` verifies separate Save and review of revision 3, dismissal without a write, and immediate Save and publish on reopen. |
| A global is scheduled | `EntryScheduleReview` checks the effect on pages using a global, route-less records and the provisional saved path of routed content. |
| A viewer opens a scheduled update | `EntryScheduleStatus` shows live revision 1, draft revision 2, the scheduler, requested time and waiting status across four model shapes. Management controls, IDs and raw timestamps stay hidden. |
| A second publisher takes over | `EntryScheduleCommands` checks the PUT revision, UTC instant, acknowledgement, null or observed version and fresh key. The returned publisher replaces the previous one while live revision 6 stays visible. Cancellation during a pause keeps edits. |
| An editor contributes | `EntryPageLifecycle` checks the warning before Save and its shortcut, both revert paths, impact reviews, automatic cancellation after immediate publish and unpublish, Trash and a copy with its own schedule read. |
| A publisher returns after a delayed run | `ScheduleStatus` shows 12:00 and 12:08 UTC as 17:30 and 17:38 in India, revision 9 and the Builds link. A failed covering build at version 31 leaves the version 30 publication intact and stops polling. `EntryPublicationDetails` separates local dispatch. |
| Cancellation conflicts with a replacement | `EntryScheduleCommands` replays a malformed DELETE with the exact key and version. A 409 refreshes both resources, preserves local edits and requires review and a new key for the replacement. |

## Other checks

- `EntryScheduleQuery` covers entry and review open, focus, visibility, a non-overlapping one-minute poll, offline suspension, failure recovery, navigation, logout and read permission. `EntryPageRefresh` checks list invalidation, clean adoption, live updates at the same revision, dirty baselines, unfinished input, validation and guarded navigation.
- `EntryScheduleCommands` covers role loss, a late PUT after account change, 401 recovery versus local 403 denial, 404, 422 and paused intake. A lost PUT replays after execution and a pause. Keyboard checks cover radio selection, focus containment, Escape, error focus and return to the publication section. Date and time values use jsdom change events.
- `schedule-time` and `ScheduleStatus` check device skew, the exact due boundary, fractional offsets and sub-minute display. All receipt reasons, unavailable history and terminal polling are covered.
- `admin-client-schedule` and `admin-client-openapi` check credentialed encoded requests, keys, body guards, strict responses, sanitized errors and request IDs against the client and OpenAPI surface.

## Local commands

```sh
pnpm --filter @lacecms/app-admin exec vitest run ReleaseMinute EntrySchedule schedule-time ScheduleStatus admin-client-schedule admin-client-openapi EntryPageLifecycle EntryPageRefresh EntryPublicationDetails PublishEntryDialog PublicationBuildStatus EntryActionsMenu EntryEditorActions session-recovery use-entry-mutations
pnpm --filter @lacecms/app-admin test
pnpm docs:check
pnpm exec vitest run --dir tests architecture-document architecture-size docs-links docs-reference docs-publication --exclude "fixtures/**"
```

The focused Admin run passed 132 tests in 19 files. The full Admin run passed 1,281 tests in 259 files. Documentation checks built and verified 28 pages, local links, fragments, resources and OpenAPI, with 14 tests passing. All 24 architecture and documentation repository tests passed.

## Repository gates

- `pnpm typecheck` passed all 38 Turbo tasks and the project configuration check.
- `pnpm lint` passed all 22 tasks, source boundaries, Admin color rules and the Drizzle schema check.
- `pnpm format:check` passed for 2,868 files.
- `pnpm exec openspec validate add-publication-schedule-editor --type change --strict` passed.
- The reviewed change set contains Admin code and tests, editing and architecture guidance, and change-local evidence. It introduces no migration, server or runtime change, Library overview route or site-wide schedule request.
