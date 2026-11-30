## Why

At 1280 × 720 the Content overview reserves a third grid column even when a section has two cards. Small labels and low-contrast boundaries make the dark workspace harder to scan, especially when identifying a search field, the current navigation item, or a focused card.

## What Changes

- Fit the Content overview grid to the cards and available workspace width. Use one Content heading, keep the section headings distinct, and provide readable card titles and metadata.
- Show collection totals with nonzero status counts and give drafts and changed entries visible emphasis. Show a compact empty summary for a confirmed empty collection.
- Prioritize titles and statuses in collection tables while preserving configured columns, usable toolbar controls, and access to the full entry content on smaller laptops.
- Separate dark surfaces and make enabled field boundaries, active navigation and filters, and card focus easier to distinguish through the shared theme contract.

## Capabilities

### New Capabilities

### Modified Capabilities

- [admin-application-shell](../../../specs/admin-application-shell/spec.md) covers a compact overview header, retained nested breadcrumbs, and current navigation indication.
- [admin-design-system](../../../specs/admin-design-system/spec.md) covers readable text and contrast for meaningful dark control boundaries and state indicators.
- [admin-remote-state-and-lists](../../../specs/admin-remote-state-and-lists/spec.md) covers responsive overview cards, collection summaries and table layout, and active collection status filters.

## Impact

This is one owner-requested admin UI maintenance session outside the [extensibility roadmap](../../../../docs/extensibility-roadmap.md) delivery units. It depends on the existing content overview, collection table and shell navigation. It has no dependency on RC5 release preparation or a new roadmap prerequisite.

The change affects the shared admin bundle on Node and Cloudflare. It follows [architecture §17](../../../../docs/architecture/admin.md) for tokens, accessibility, and UI source boundaries, and [§20](../../../../docs/architecture/workspace.md#20-testing-strategy) for verification. It preserves API and URL contracts, permissions, publication behavior, content models, and theme preferences. Storage, the public site, and new collection actions are outside the session.
