## Why

Lace imports and publishes galleries with stable keys such as `media`, but the admin draft form only accepts ULIDs. This blocks ordinary edits to imported content, including changing gallery video playback from Ambient to Player.

## What Changes

- Validate existing block keys in the admin with the same format rule used by server-side draft validation, and preserve each key in the submitted draft.
- Keep the existing per-entry uniqueness checks and block-level validation messages. Newly added, inserted, and duplicated blocks still receive distinct ULIDs.
- Cover a gallery playback edit under its original `media` key and the rejection of malformed and repeated keys.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-draft-editor-blocks` — allow existing named keys accepted by the block registry during draft submission.

## Impact

This is a standalone admin compatibility fix outside the roadmap sessions. It affects the admin form and the shared content package, following [architecture §17](../../../../docs/architecture/admin.md) and the existing [block registry contract](../../../specs/block-registry/spec.md). It uses the current shared package dependency and requires no schema migration, reimport, API payload change, or edit to published content.
