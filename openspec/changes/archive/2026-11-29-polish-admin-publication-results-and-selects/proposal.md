## Why

On the collection screen, an administrator reviewing a 50-entry publication must expand results and scroll inside the panel to find later entries. The four outcomes look alike, and the collection sort arrow sits against the field edge.

## What Changes

- Show the complete ordered group in page flow on the first results render and after recovery.
- Animate a determinate bar as publication counts advance and give each row a labeled status badge.
- Move the completed group's dismiss action to an accessible close icon at the upper right.
- Give admin dropdown fields a consistent trailing chevron inset, including collection sort and filter fields.
- On Builds, show the ten newest builds first and append up to ten older builds per click on “Load more builds”. Hide the button when history is exhausted.
- Align the outer edges of the entry title field with the main editor column on pages and collection entries.

## Capabilities

### New Capabilities

### Modified Capabilities

- `admin-remote-state-and-lists` covers publication results, progress, dismissal and the page size of build history.
- `admin-design-system` covers dropdown indicator spacing and the horizontal alignment of editor titles.

## Impact

This is one post-release admin UI session following roadmap BP1D. Review the publication panel and dropdowns on the collection screen, then follow “View builds” to verify history pagination. Architecture §§10, 12 and 17 govern publication, bounded result reads and the admin client. The work uses the shipped BP1 group counts and result pages, shared admin primitives and existing theme tokens. Server processing, result retention, permissions, build tracking and release packaging are outside scope.
