## ADDED Requirements

### Requirement: The managed backup runner holds a Compose maintenance window

Managed production Compose SHALL offer an operator opt-in for an
independent host runner associated with one configured project. The API
SHALL use a private, narrowly scoped handoff. The deployment SHALL give
neither the API nor any other public-facing container access to the
Docker socket, host control commands or archive storage.

The runner SHALL check the exact Compose project, services and source
bindings. It SHALL fence new writer work and verify graceful completion of
in-flight activity before stopping the API, dispatcher and builder when
present. Unknown writers, forced termination or unverified shutdown SHALL
prevent capture. The runner SHALL leave the object store and static
release serving process available and SHALL restart only writer services
stopped for the run, respecting dependencies. Recovery SHALL check
service health and preserve queued work and the previously published
static release.

#### Scenario: Managed capture with and without a public site

- **WHEN** the managed runner backs up either a populated site installation
  or one without a builder
- **THEN** the confirmed writer set remains stopped during capture, the
  archive includes committed data and original media, and the previously
  running services resume without starting an absent or pre-stopped service

#### Scenario: A writer does not shut down cleanly

- **WHEN** an upload, background operation or builder cannot be shown to
  have settled before the maintenance timeout
- **THEN** the runner fails the attempt before capture, preserves the
  existing release and reconciles the services affected by that attempt
