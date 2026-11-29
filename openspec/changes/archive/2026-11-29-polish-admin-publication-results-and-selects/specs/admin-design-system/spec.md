## ADDED Requirements

### Requirement: Dropdown fields align their trailing chevron

Every admin dropdown field with a trailing chevron SHALL display one vertically centered indicator at the same trailing inset as the shared select trigger. The field SHALL reserve enough room to keep long selected labels clear of the indicator. The indicator area SHALL activate the same control as the field.

#### Scenario: Collection sorting and filtering use the shared inset

- **WHEN** an administrator uses the collection sort field or a field, operator or boolean value dropdown in collection filters
- **THEN** each closed field shows the same trailing inset as a dropdown in the entry editor, and clicking the indicator opens the field.

#### Scenario: Space for a long label is limited

- **WHEN** a long value is selected in a constrained-width dropdown
- **THEN** its displayed text fits or truncates before the chevron, which stays centered at the same inset, and keyboard selection remains available.

### Requirement: Entry title fields align with the main content column

The title field on pages and collection entries SHALL span the main editor column, with its left and right edges aligned with the Fields or Blocks section below it. This alignment SHALL hold in wide and stacked layouts and on hover, keyboard focus and validation errors. Globals SHALL keep their system-owned title at the start of the same column.

#### Scenario: A page has fields below its title

- **WHEN** an editor hovers or focuses the title on a page whose main content is Fields
- **THEN** both edges of the title input line up with the outer edges of the Fields card.

#### Scenario: A collection entry has blocks

- **WHEN** an editor opens a collection entry with Blocks in the main column and narrows the viewport to the stacked layout
- **THEN** the title field continues to span the Blocks section width and fits within the viewport.
