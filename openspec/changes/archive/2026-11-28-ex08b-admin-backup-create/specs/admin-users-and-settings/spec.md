## ADDED Requirements

### Requirement: Settings lets administrators create a backup and inspect its latest status

Settings SHALL present a **Backups** section only to sessions authorized
for `settings:manage`. The section SHALL provide **Create backup** when
the authenticated backup state permits a new run. An accessible confirmation
SHALL explain that the CMS and API-served media can be temporarily unavailable.
Confirmation SHALL submit the observed latest-run precondition and one
stable key for that attempt. Closing the dialog without confirmation SHALL
start no job.

The section SHALL distinguish loading, no runs, disabled, unavailable,
stale, and reported run phases. It SHALL display the relevant latest-run
times in local human-readable form, show a safe recovery action on failure
and prevent a second submit during a pending request or active run. It
SHALL poll at bounded intervals while the run is pending or active, and
retry status after a temporary loss of connectivity. A reload after the CMS
returns SHALL obtain the durable latest status. The UI SHALL retain
last-confirmed values as stale during a transport failure, re-read status
before retrying an ambiguous submission, and use existing expired-session
recovery for a confirmed authentication failure. It SHALL provide no
archive browsing, download or restore control.

#### Scenario: An administrator confirms and the API goes offline

- **WHEN** **Create backup** is confirmed and polling briefly fails during
  maintenance
- **THEN** the browser describes status as temporarily unavailable, retains
  its last-confirmed state as stale and shows the confirmed outcome when
  the API returns without submitting another backup

#### Scenario: Backups are unavailable or Settings is unauthorized

- **WHEN** an administrator visits an installation with no configured runner,
  or an editor or viewer opens Settings directly
- **THEN** the administrator sees the appropriate setup or retry guidance
  without an enabled start action, and the unauthorized user sees access
  denied without a backup request

#### Scenario: The latest run failed

- **WHEN** the status read reports a failed run
- **THEN** Settings shows its safe summary and time, distinguishes verified
  capture from unresolved recovery when applicable, and offers a new run
  only if the server confirms readiness
