## ADDED Requirements

### Requirement: Required CI exercises a bounded Admin browser suite

Every pull request and main push covered by the quality workflow SHALL run a local Chromium Admin smoke suite using the pinned toolchain and same-run build outputs. It SHALL exercise block authoring, reordering and saving plus role-restricted publication and isolation of a later draft. It SHALL require no production data, service credentials or opt-in label.

#### Scenario: The editor works for both roles

- **WHEN** the required browser cases pass with the local fixtures
- **THEN** the job contributes success to the existing aggregate quality check and unrelated test partitions can run independently

#### Scenario: A required browser case disappears or fails

- **WHEN** a selected case fails, times out, is missing or skipped, or its job is cancelled or skipped
- **THEN** aggregate quality cannot pass even if the remaining checks succeed

### Requirement: Completed roadmaps retain open decisions and verification work

The documentation index SHALL classify the completed extensibility roadmap as historical. Maintained planning references SHALL direct future work to the backlog and just-in-time OpenSpec proposals until another roadmap is selected. Archiving the roadmap SHALL preserve completed session history, open owner checks and outstanding deferrals without treating shipped capabilities as unimplemented.

#### Scenario: Maintainer reviews outstanding work

- **WHEN** the maintainer follows planning references after roadmap archival
- **THEN** EX1–EX8 completion, shipped conditional visibility, genuinely deferred capabilities and the current owner verification list are distinguishable and linked

#### Scenario: RC5 task closure survives the move

- **WHEN** the historical release decision is reviewed
- **THEN** it records the accepted receipt, unknown initial cache state and owner waiver of the RC5 rerun without claiming a new run or changing the release tooling requirement
