## ADDED Requirements

### Requirement: The publication panel presents the entire group

On first display and after recovery, the panel SHALL show every group member in recorded order in the page's normal scroll flow, without an expansion control or an independently scrolling result list. Each entry SHALL retain its label, revision and applicable diagnostics. Each outcome SHALL have both a visible text label and a theme-aware status color.

#### Scenario: A later result needs attention

- **WHEN** a recovered group has 50 entries and the last entry failed
- **THEN** the administrator can scroll the page directly to the last entry, read its failed status and diagnostic, and use its review controls.

#### Scenario: Rows have mixed outcomes

- **WHEN** a group contains published, already current, failed and pending entries
- **THEN** each row shows its corresponding labeled status in both light and dark themes.

### Requirement: The panel reports publication progress and offers dismissal on completion

While the group is open the admin SHALL show an accessible progress bar measuring processed entries against the total. The fill SHALL animate when the reported count advances and SHALL update without animation when reduced motion is requested. The panel SHALL offer a keyboard-operable close icon named “Dismiss results” in the upper-right corner only after group closure.

#### Scenario: A poll reports a mixture of outcomes

- **WHEN** 7 of 20 entries have published, 2 were already current and 1 failed
- **THEN** progress reads 10 of 20 and the remaining 10 entries are pending.

#### Scenario: A completed result is dismissed

- **WHEN** the group closes with a covering build still in progress
- **THEN** the panel shows the final counts and separate build feedback, and activating its upper-right close icon dismisses the panel.

## MODIFIED Requirements

### Requirement: Build history can be traversed from Admin

Builds SHALL request the ten newest builds on first load and show all available rows if fewer exist. While older builds are available, an accessible “Load more builds” button below the history table SHALL request and append the next ten records or the remaining records on the last page. The button SHALL disappear when there is no continuation. Every loaded row SHALL retain the existing detail and status behaviors, including administrator retry for eligible records. Polling and manual request or retry refreshes SHALL preserve a coherent newest-first list without duplicating rows. The entry editor SHALL continue its bounded current build-status polling independently of the history pages opened on Builds.

#### Scenario: An administrator reaches older build history

- **WHEN** an administrator opens Builds with 23 recorded builds and uses the button twice
- **THEN** the table shows 10, then 20, then all 23 in newest-first order, the button disappears, and detail and retry work for eligible older rows.

#### Scenario: History fits on the first page

- **WHEN** there are ten or fewer builds
- **THEN** Builds shows all available records or its empty state and offers no load-more button.

#### Scenario: A new build appears during polling

- **WHEN** Builds has loaded more than one page and a poll detects a new build newer than the displayed rows
- **THEN** it appears first and no build is shown twice across the refreshed pages.
