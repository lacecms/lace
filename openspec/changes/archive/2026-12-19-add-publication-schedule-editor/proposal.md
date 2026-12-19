## Why

[SP5](../../../../docs/archive/scheduled-publication-roadmap.md#sp5) brings the SP3 session API into the entry editor. Publishers need to choose a release time, and every writer needs to know when a later save could go live without another manual publication.

## What Changes

- Show one pending appointment or its latest outcome alongside the live and draft state for pages, collection entries and globals. Distinguish an overdue appointment, CMS completion and the build covering a published revision.
- Extend Publish with an optional local date and minute. Keep immediate publication as the default and preserve Save and publish. Require a clean saved draft, an unambiguous future instant and explicit consent to publish the latest saved draft at execution.
- Let any publisher change the time after reviewing the saved draft or cancel a pending appointment even with local edits and during an intake pause. Warn writers before saving or reverting scheduled content.
- Refresh private state without losing edits, preserve ambiguous attempts for exact retry and require a new review after a conflict. Cover permissions, keyboard operation, time transitions and recovery with controlled responses.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [`admin-draft-editor-publication`](../../../specs/admin-draft-editor-publication/spec.md) — appointment and result presentation, review, management, authoring warnings and safe recovery in the existing editor.

## Impact

Follow [ADR 0037](../../../../docs/adr/0037-scheduled-publication.md) and architecture [§10](../../../../docs/architecture/publication.md), [§12](../../../../docs/architecture/api.md), [§14](../../../../docs/architecture/security.md) and [§17](../../../../docs/architecture/admin.md). Extend the Admin client, entry page, publication controls, tests and editing guidance. Preserve [draft reconciliation](../../../specs/admin-draft-editor/spec.md) and [session recovery](../../../specs/admin-remote-state-and-lists/spec.md).

SP5 depends on [SP3](../../../../docs/archive/scheduled-publication-roadmap.md#sp3) and consumes the existing [REST contract](../../../specs/rest-contracts/spec.md) and [schedule semantics](../../../specs/scheduled-publication/spec.md) on Node and Cloudflare. SP4 owns execution. No new endpoint, migration, permission, runtime switch or client-side execution. Recurrence, automatic unpublication and scheduled groups remain excluded. The Library overview, integrated browser journeys and rollout verification belong to SP6.
