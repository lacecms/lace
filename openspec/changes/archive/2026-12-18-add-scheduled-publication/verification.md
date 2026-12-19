# SP1 verification — 2026-12-18

Node 24.22.1 and pnpm 12.21.0. All databases were disposable local fixtures.

| Check | Result |
| --- | --- |
| Application schedule values and guards | 8 passed |
| Drizzle inventory, schema migrations and ledger | 6 passed. The generated 0009 snapshot follows 0008. Earlier SQL and snapshots are unchanged. |
| Node repository contracts, SQLite and profile migration suites | 452 passed, including 222 contract cases each on file-backed and in-memory SQLite |
| Local D1 repository contracts and migration suites | 236 passed, including all 222 contracts on D1 and shared migration cases on both stores |
| Application and DB packaged exports | 3 passed |
| Documentation links and architecture diagram | Passed |
| Root typecheck, lint, format check, db:check and strict change validation | Passed |

The six new shared contracts cover version contention, detached reads,
replacement, discovery, failure rollback, cascade and isolation. The same
queries used the processing and notification indexes. Pending lists scan
requested time and ID ascending. Completed lists scan completion time and
ID descending. No plan needed a temporary sort. A separate Drizzle check
upgraded populated 0008 stores, closed and reopened SQLite and restarted
workerd with its persisted D1 data. Repeating the chain preserved both
the pending appointment and published result with ten ledger entries.

## Environment

The sandbox denied TCP listen on 127.0.0.1, so ordinary Miniflare startup
could not complete. A temporary file transport connected Vitest to the
installed Miniflare D1 database and object-entry workers in `workerd test`
with the native D1 binding. The adapter forwarded SQL, parameters, batches,
results and error messages. No transport changes are part of the repository.
The native Miniflare listener path remains unverified here. Remote D1,
deployment and live execution were outside SP1.

No production caller registers intake, publication processing, HTTP or Admin
actions. The [next session](../../../../docs/archive/scheduled-publication-roadmap.md#sp2)
owns management commands and atomic publication.
