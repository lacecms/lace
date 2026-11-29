## Why

A saved-draft Astro preview fails with `PREVIEW_RENDER_FAILED` when a page
links to the valid public route `/p/press-release`. The adapter applies the
private generation-path check before determining what the link represents.
[Lace CMS 1.0 audit, finding 7](page://page_422b3a21dfd08191b6efbf905d01ba3b)

## What Changes

- Resolve ordinary page links under the configured public site base even when
  their path starts with `/p/`. With a public base of `/journal/`,
  `/p/press-release` opens `/journal/p/press-release` on the public origin.
- Preserve in-page fragments and the existing new-tab, opener and referrer
  protections for public navigation. Apply the existing generation and
  inventory checks to private resource references and downloads.
- Verify the generated HTML and resource loading through the packed Astro
  adapter, and document the distinction in the Astro integration guide.

## Capabilities

### New Capabilities

### Modified Capabilities

- `astro-draft-preview` specifies how a public page path can overlap the
  preview gateway's generation namespace and how resource references are
  scoped to the current generation.

## Impact

Finding 7 is a single maintenance session following PV1C, the Astro
integration checkpoint in the [extensibility roadmap](../../../../docs/extensibility-roadmap.md#pre-10-priority-pv1--protected-saved-draft-preview).
The correction belongs to the shared `@lacecms/astro` render-output pass used
by the VPS and Cloudflare runners. It builds on the static preview integration
and packaged acceptance fixture delivered in PV1.
[Architecture §13](../../../../docs/architecture/rendering.md#137-draft-preview-integration-selected-pv1-scope) ·
[Accepted Astro preview contract](../../../specs/astro-draft-preview/spec.md)

The session covers build-time rewriting of HTML links and the existing resource
classification it invokes. Site code remains responsible for runtime-created
URLs. The existing protected delivery contract governs the gateway, sessions,
manifest and storage on both runtimes. Ordinary site builds use the published
loader and bypass the preview render-output pass.
[Protected delivery contract](../../../specs/draft-preview-delivery/spec.md)
