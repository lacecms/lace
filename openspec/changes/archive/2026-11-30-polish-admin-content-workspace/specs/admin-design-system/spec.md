## ADDED Requirements

### Requirement: Admin controls distinguish their boundaries and active states
The dark Content workspace SHALL distinguish the page, sidebar, and overview
card surfaces, and SHALL use a separate visual treatment for meaningful control
boundaries and decorative separators. In both shipped themes, the visible
boundary of an enabled collection search or select control SHALL contrast at
least 3:1 against its adjacent surfaces. Where a focus ring or current or
selected marker identifies a control state, that indicator on the affected
overview, sidebar, or collection toolbar controls SHALL contrast at least 3:1
against adjacent colors on which it is displayed. An indicator SHALL remain
visible when its control is also hovered or focused. Text and status badges
SHALL retain at least 4.5:1 against their rendered backgrounds, including on
hovered cards. The shared theme token contract SHALL apply to all these colors.

#### Scenario: Dark search is easy to identify before focus
- **WHEN** the enabled collection search field and available sort and filter selects render against the dark workspace
- **THEN** each boundary reaches 3:1 against the surrounding surface and field fill, and placeholder or selected text reaches 4.5:1 against its fill

#### Scenario: Focus remains visible on an actionable card
- **WHEN** a keyboard user focuses a Content card link in either theme
- **THEN** the indicator reaches at least 3:1 against its adjacent rendered surface and the card title, metadata and badges retain their text contrast

#### Scenario: Hover does not erase an active state
- **WHEN** an active sidebar route or collection status filter is hovered or keyboard focused
- **THEN** its active marker and any visible keyboard focus indicator reach at least 3:1 against their adjacent colors
