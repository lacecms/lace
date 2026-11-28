## Why

Publishing a collection of small records currently requires opening and confirming each entry. Administrators need to release the selected drafts together as one editing action, see which entries need attention and request one static rebuild when the group finishes.

## What Changes

- Offer checkboxes in routed and route-less collection lists. Select all covers the currently loaded rows. Confirm the saved revisions, track progress, clear successful selections and keep actionable errors on failed rows.
- Persist a resumable group and per-entry outcomes in the installation database. Publish each eligible entry independently and skip an already current publication.
- Process bounded portions through Cloudflare Queues on Workers and the existing Node polling infrastructure against SQLite on VPS and Node dev. Recover after lost notifications, duplicate delivery or process interruption.
- For grouped publications, commit each successful snapshot with its durable group result. Close the group and request one build through the existing outbox if any revision was newly published. Individual publish keeps its synchronous API and existing build contract.

## Capabilities

### New Capabilities

- `collection-bulk-publication` — admission, independent row outcomes, dependency order, runtime processing and recovery.

### Modified Capabilities

- `admin-remote-state-and-lists` — selection, confirmation, progress and row-level recovery in collection tables.
- `content-use-cases` — grouped publication records the durable row result in the guarded mutation.
- `d1-content-repositories` — D1 admission and atomic grouped row completion.
- `site-build-dispatch` — finalization owns the grouped build request.

## Impact

This selects the bulk publication candidate in [backlog](../../../../backlog.md) as one feature, BP1, with four implementation sessions. BP1A defines SQL state and publication/finalization semantics, BP1B delivers the admin REST contract and Node processing, BP1C delivers Queues and D1 recovery, and BP1D delivers the table and cross-runtime journey. They share one proposal because only the complete path verifies the editor's result and its one-build guarantee across supported installations.

Architecture §§9–10, 12, 14–18 and 21–22 govern this work. At apply, record BP1 in the roadmap and amend §10 and the outbox decision before introducing its group-specific exception. Dependencies include the current guarded publication plan, entry references, build outbox and SQLite/D1 migrations. Generated Worker deployments gain a Queue binding and consumer. Scope covers one collection per selection and immediate publication of saved drafts. Mass unpublish/delete, selection across unloaded results, scheduled releases, an atomic site-wide release and a new Redis/Valkey service are outside BP1.
