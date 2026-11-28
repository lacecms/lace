## ADDED Requirements

### Requirement: The managed runner delegates capture to the matching backup CLI

The operator SHALL be able to run `lace backup runner --config <file>`
outside the serving runtime, with a private configuration for one
installation. It SHALL fix the target, identity, archive root and runner
credentials independently of browser input. Operator opt-in SHALL authorize
the fixed capture invocation after the adapter proves that the selected
database and media writers are paused and in-flight writes have settled.
The runner SHALL invoke the matching release's existing capture pipeline
only after that proof. On Compose it SHALL supply `--quiesced` to the
existing create command. It SHALL use a new private
destination under the configured root for each attempt and record capture
success only after the CLI reports a verified completed backup at that
destination.

The runner SHALL use durable, single-owner execution and bounded
preflight, drain and capture. After success, failure or restart, it SHALL
attempt to resume the installation once capture termination is confirmed.
It SHALL preserve completed backups and incomplete directories for
operator inspection. If safe automatic resumption cannot be established,
the runner SHALL record the condition, keep the maintenance state
recoverable and provide a documented operator recovery path rather than
starting another capture. The manual create and restore commands SHALL
retain their existing behavior.

#### Scenario: The runner verifies and reports a managed capture

- **WHEN** the runner claims an accepted job, verifies the release and source
  and establishes the maintenance window
- **THEN** the existing CLI produces a private verified backup that can be
  planned and restored by the same CLI contract

#### Scenario: Preflight or capture is interrupted

- **WHEN** source selection disagrees, writers do not drain, or the runner
  stops while capture is in flight
- **THEN** recovery reconciles ownership and capture termination, preserves
  existing output, records the confirmed outcome and never declares an
  unverified capture successful

### Requirement: The managed D1 export has a private recovery journal

Managed remote capture SHALL use the D1 Export API and the existing
archive pipeline. Before the initial request, further polling and
download, respectively, it SHALL persist the start intent, provider
bookmark and explicit terminal outcome in an owner-only journal bound to
the backup run, claim generation and selected database. Status, logs
and archives SHALL exclude the bookmark, provider credentials and signed
download URL. The journal SHALL exclude credentials and signed download URLs.

Recovery SHALL poll a known export using its recorded bookmark. If the
initial response was lost or D1 does not confirm termination, recovery
SHALL preserve the unresolved state and require operator verification
before reopening writes. It SHALL never issue a second initial export
request for the same run. A terminal provider result SHALL remain distinct
from successful download, archive verification and service recovery.

#### Scenario: Export fails after D1 supplied a bookmark

- **WHEN** the runner restarts with a matching saved bookmark and an export
  that may still be running
- **THEN** recovery polls that export and uses the confirmed provider outcome
  to decide whether resumption is safe without retrying capture

#### Scenario: Initial export acknowledgement is lost

- **WHEN** the export request might have reached D1 but the runner has
  no stored bookmark or terminal result
- **THEN** recovery preserves the maintenance fence for operator verification,
  reports the unresolved state and starts no second export
