## ADDED Requirements

### Requirement: Project code can access only staged build inputs

For Compose publication and preview, all dependency hooks, project configuration, Astro integrations and their descendants SHALL execute outside the filesystem and process context that reads the original checkout. Only trusted staging code SHALL read the source mount. Project code SHALL have no access to the original checkout, operator environment, trusted process credentials or live release storage through paths, process handles or control interfaces. Publication SHALL retain the documented build export credential and site settings and SHALL promote only validated output through trusted code. If isolation is unavailable, the job SHALL fail before project code starts.

#### Scenario: Operator files coexist with legitimate site inputs

- **WHEN** a mounted standalone or workspace installation contains ordinary site inputs alongside `.lace/cloudflare-operator.env`, `worker/.dev.vars`, private `.dev.vars.*` variants, `.lace/tls/`, `.wrangler/` or private `.lace-env-*/prepared` remnants, including under a nested CMS project
- **THEN** neither staging mode includes those private entries, even if tracked or readable, and ordinary site and workspace inputs remain available
- **AND** excluded credentials and their paths do not appear in build diagnostics, releases or preview artifacts

#### Scenario: A supported publication runs with build hooks

- **WHEN** a selected site uses a permitted dependency install hook and an Astro integration
- **THEN** each runs with the staged workspace and its supported build environment, with no view of the original checkout or writable served release
- **AND** success for the requested version makes the complete new site current through the existing atomic switch

#### Scenario: Executor unavailable or output unsafe

- **WHEN** isolation cannot be established, a job cannot be confirmed stopped, or returned output contains a link, special file or escaping path
- **THEN** the builder refuses promotion, preserves current and previous releases, and reports a bounded failure through the existing contract
