## ADDED Requirements

### Requirement: All editable rich-text fields share document paste cleanup

The admin SHALL automatically clean recognized Microsoft Word and Google Docs HTML on rich paste in every editable rich-text field, including model fields, block data, groups and list items. Equivalent input and selection context SHALL produce equivalent content across these fields. Source recognition SHALL require structural clipboard evidence. Ordinary HTML, internal editor copies, plain-text paste and paste into a code block SHALL retain their existing safe behavior. Opening or reloading a draft SHALL NOT invoke cleanup.

#### Scenario: The same excerpt is pasted into different fields

- **WHEN** a writer pastes the same recognized excerpt into empty rich-text controls in a rich-text block, a model field and a group inside a list
- **THEN** each field receives the same structured content with no source-specific setting or confirmation

#### Scenario: A source name appears in ordinary content

- **WHEN** a writer pastes ordinary HTML mentioning Word, Google Docs or the literal text `mso-list` without corresponding markup
- **THEN** the ordinary safe paste rules apply without source-specific conversions or notices

#### Scenario: Internal copies retain formatting

- **WHEN** a writer copies an existing Lace heading, nested list and link into another empty rich-text control
- **THEN** the supported structure and link options survive without a cleanup notice

#### Scenario: The author requests text only

- **WHEN** a writer pastes plain text, requests paste without formatting or pastes into a code block with plain text available
- **THEN** no source formatting is imported, and code receives unmarked text with spaces, tabs and line breaks intact

#### Scenario: A viewer attempts paste

- **WHEN** a viewer dispatches a paste into a read-only rich-text control
- **THEN** the document, dirty state and history stay unchanged and no draft request or cleanup notice occurs

### Requirement: Document paste preserves supported meaning and removes source markup

For recognized HTML the editor SHALL preserve visible text in reading order, word boundaries across runs, paragraph and hard-break boundaries, supported headings H1–H4, quotes, lists, rules, code, emphasis and safe links wherever the shared grammar permits. Unsupported heading levels SHALL become paragraphs. Explicit bold, italic and strike styling on text runs SHALL map to supported marks. Fonts, colors, sizes, layout, classes, identifiers, private metadata, comments, scripts, stylesheets and event handlers SHALL NOT become content or stored attributes. Processing SHALL NOT execute source code, fetch referenced resources, upload data or log clipboard contents.

#### Scenario: Word represents list items as styled paragraphs

- **WHEN** consecutive Word list paragraphs contain generated decimal markers for “First” and “Second” with a subordinate bullet “Child” under “First”, followed by an ordinary paragraph
- **THEN** one ordered list contains two items with a nested bullet list under the first, no duplicate marker text or list attributes, and the final paragraph remains outside the list

#### Scenario: A generated marker cannot be identified reliably

- **WHEN** a Word paragraph has ambiguous list metadata and begins with authored text “2026. Plans”
- **THEN** the text survives as a paragraph including its prefix, without inventing a list or losing digits

#### Scenario: Google Docs wraps content in styled spans

- **WHEN** a Docs fragment wraps an H2 and a paragraph in a normal-weight bold wrapper, splits “Hello world” across a normal run and a bold italic run, then includes a line break, struck text and a semantic nested list
- **THEN** the heading and list hierarchy survive, the space remains, only “world” gets bold and italic, the break and strike survive, and wrapper styling is absent

#### Scenario: Unsupported formatting surrounds readable text

- **WHEN** a recognized fragment contains an H5, colored underlined text and a styled code block
- **THEN** the H5 becomes a paragraph, the words remain without color or underline and the code retains its literal whitespace without marks or attributes

#### Scenario: Links and active content are mixed

- **WHEN** recognized HTML contains a link to `/guide` with target `_blank` and rel `noopener nofollow`, links to `javascript:alert(1)`, `//host` and `entry:post-a`, event attributes and script content
- **THEN** only the first link survives with exactly its href, target and `nofollow`, all other labels remain readable without links and no executable content survives or runs

### Requirement: Loss and failed paste have predictable outcomes

The editor SHALL keep non-empty table cell text in row order with visible separation between cells and rows, omit images and embedded objects, and retain surrounding text. If recognized HTML cannot produce a usable valid insertion, the editor SHALL try the clipboard's nonblank plain text once as literal text. If neither representation works it SHALL preserve the document, selection, dirty state and undo history. It SHALL provide visible, accessible, field-local feedback for flattened tables, omitted objects, plain-text fallback or rejection without moving focus or blocking Save. Routine removal of styling or an unsafe link alone SHALL be silent.

#### Scenario: A table and an image occur between paragraphs

- **WHEN** a writer pastes a recognized fragment containing “Before”, a table with rows A/B and C/D, a remote image and “After”
- **THEN** the editor keeps the six text values once in order, distinguishes the cells and rows, creates no table or media nodes and reports the table conversion and image omission without a network request

#### Scenario: Only the plain-text representation is usable

- **WHEN** a recognized fragment has no usable content and its plain text is `<b>Notes</b>`
- **THEN** the editor inserts the literal characters once, announces the fallback and creates no bold mark from the tags

#### Scenario: Nothing usable can replace a selection

- **WHEN** the clipboard contains only a recognized image wrapper and no usable plain text
- **THEN** the selected words remain selected and unchanged, no undo step is added and the editor reports that nothing was inserted

### Requirement: Cleaned paste is one local edit

The editor SHALL replace only the current selection or insert at the caret in one undoable edit. The resulting complete document SHALL pass shared rich-text validation before becoming a draft value. Paste SHALL NOT initiate a save, change another field or bypass existing revision checks.

#### Scenario: Undo and redo isolate the paste

- **WHEN** a writer types text, selects part of it and pastes a multi-paragraph Word excerpt
- **THEN** one undo restores the entire pre-paste document including the preceding typing, and one redo restores the cleaned content exactly once

#### Scenario: Save and reload preserve the result

- **WHEN** a writer explicitly saves a draft after a Docs paste and reopens it
- **THEN** the normal complete-draft request carries the validated structured result, reopening preserves it and the form starts clean

#### Scenario: Another writer saved first

- **WHEN** a save after a paste encounters a revision conflict
- **THEN** the ordinary conflict flow retains the local cleaned edit without overwriting the newer server revision
