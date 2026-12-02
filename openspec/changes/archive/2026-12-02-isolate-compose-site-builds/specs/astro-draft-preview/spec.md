## ADDED Requirements

### Requirement: Preview execution cannot modify a public release

Throughout dependency installation, rendering, failure handling and recovery, Compose preview project code and its descendants SHALL have no access to the original checkout, public release volume, publication cache or authority to promote a public release. The trusted runner SHALL deliver validated preview output only to the generation's private destination. Production and opt-in local preview SHALL use the same execution boundary.

#### Scenario: Ready preview alongside an existing release

- **WHEN** a preview successfully renders a committed generation while Nginx serves an existing site
- **THEN** only the private generation becomes ready, and public bytes, release metadata, current pointer and retained previous release stay identical throughout execution

#### Scenario: Interrupted or unsuccessful preview

- **WHEN** installation or rendering fails, times out or is interrupted by a builder restart
- **THEN** public release contents and pointers remain intact throughout, partial preview output is never promoted, and recovery fences the old execution before accepting new work

#### Scenario: Publication after preview

- **WHEN** publication is pending when preview exits
- **THEN** the scheduler admits publication first with clean job inputs, and only its successfully validated result can replace the public site
