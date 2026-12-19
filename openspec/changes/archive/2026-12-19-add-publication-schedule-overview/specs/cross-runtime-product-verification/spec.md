## ADDED Requirements

### Requirement: Scheduled publication runs without an open browser on both runtimes

The same controlled-clock Chromium journey SHALL use real Admin sessions, Node with file-backed SQLite and a local Worker with D1. It SHALL exercise the configured Node poll and Worker minute discovery and Queue consumption, including repeated delivery. It SHALL compare public reads, authenticated exports, schedule receipts, build work and actual Astro HTML against shared expectations. A mocked list or direct processor call SHALL NOT satisfy this proof.

#### Scenario: Another writer finishes a scheduled update
- **WHEN** a publisher schedules an update to a live entry in Admin, closes the tab and a separate editor saves a distinguishable newer draft and closes the editor
- **THEN** a check just before the requested instant leaves the live API, export, public version and rebuilt HTML at their prior values with no new build request
- **AND** after the clock reaches the deadline, server-side delivery without a browser publishes the editor's saved revision once under the original scheduler's authority

#### Scenario: The receipt precedes site delivery
- **WHEN** the appointment has committed, the build has yet to complete and the reader reopens Schedule in a fresh tab
- **THEN** Scheduled omits the entry and Results agrees with the receipt on requested and actual times, revision and target public version
- **AND** another poll or duplicate delivery leaves that receipt, one public version increment and one logical build request intact
- **AND** the successful build uses the runtime's authenticated export and the emitted route contains the later saved value without the superseded draft, private schedule data or credentials

#### Scenario: Readers use both views by keyboard
- **WHEN** a viewer navigates from Library through both populated views and opens an entry on desktop and at 375 CSS pixels
- **THEN** controls have visible focus, all information remains reachable without horizontal page scroll and management is absent
- **AND** audits of both views and the publisher's schedule confirmation in light and dark themes pass WCAG 2.x A and AA on real data

### Requirement: Scheduled delivery failures and follow-up releases are independently observable

The browser proof SHALL verify on each backend that execution failures and cancellation leave public content and build work unchanged. It SHALL distinguish build failure after a successful publication from failure to publish and verify that follow-up scheduling replaces the previous outcome.

#### Scenario: A later draft fails publication validation
- **WHEN** a valid saved draft is scheduled and a subsequent allowed save makes the latest draft unpublishable before execution
- **THEN** Results reports Failed with the invalid draft reason and no earlier revision is substituted
- **AND** correction alone does not retry the failed work

#### Scenario: Publication authority is lost
- **WHEN** another administrator removes the scheduler's publication permission before execution
- **THEN** an authorized reader sees Failed for lost authority and restoring permission does not revive that appointment

#### Scenario: A publisher cancels before delivery
- **WHEN** a publisher cancels the observed appointment in the editor and delivery occurs after its deadline
- **THEN** the entry stays out of Scheduled and Results retains Cancelled with the manual reason and original scheduler

#### Scenario: A build fails and the publisher schedules another release
- **WHEN** a controlled provider fails after CMS publication and the publisher reopens the editor from Results
- **THEN** the receipt remains Published, build evidence reports failure and the prior successful site output is retained
- **AND** scheduling a subsequent saved update replaces that result with one pending appointment without a public change until its own successful execution
