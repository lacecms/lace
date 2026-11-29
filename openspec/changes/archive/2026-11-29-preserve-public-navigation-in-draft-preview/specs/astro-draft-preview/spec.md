## MODIFIED Requirements

### Requirement: Generation prefixes preserve resources and public navigation
Private artifacts SHALL load below the generation prefix on the preview host.
The integration SHALL distinguish resource URLs from navigational links,
preserve same-document fragments, and resolve other site-page links against
the configured public site URL including any public base path. Page navigation
SHALL open a new tab without opener/referrer access so an embedded preview is
not replaced by public-site navigation. Existing external link semantics such
as nofollow SHALL be retained. The integration SHALL NOT use a blanket HTML
base URL that redirects private resources to the public site. Custom runtime
URL construction SHALL be documented as a site integration responsibility.

An ordinary site-page link SHALL resolve as public navigation even when its
path starts with `/p/`. Its query and fragment SHALL be preserved in the
public URL. If the Astro render uses the exact current generation prefix for
a page link, the integration SHALL remove that prefix when deriving the
public destination. A page link already under the configured public base
SHALL include that base only once in the resulting URL.

Resource-bearing HTML and CSS and links recognized as local assets or
downloads SHALL retain generation-scoped validation. A resource URL on the
render origin with a `/p/` path outside the current generation prefix SHALL
fail the preview build with `PREVIEW_RENDER_FAILED`. A local resource SHALL
resolve to an emitted file or a captured original for this generation.

#### Scenario: Prefixed asset graph
- **WHEN** the page loads CSS with a font/background URL and a script with a dynamic import
- **THEN** all required private resources load within the authorized generation and work at desktop and narrow widths

#### Scenario: Root-relative public link and local anchor
- **WHEN** preview contains `/about` and `#details`, and the public site has a configured base path
- **THEN** the first opens the correctly based public URL in a new tab and the second navigates within the current preview

#### Scenario: Public page path starts with the preview gateway prefix
- **WHEN** the public site base is `https://published.example/journal/` and the rendered preview contains a page link to `/p/press-release?from=preview#summary`
- **THEN** the build succeeds and the link opens `https://published.example/journal/p/press-release?from=preview#summary` in a new tab with `noopener` and `noreferrer`

#### Scenario: A page link already carries a base or the current generation prefix
- **WHEN** the public site base is `https://published.example/journal/`, the current preview prefix is `/p/current/`, and the rendered page links to `/journal/p/press-release` and `/p/current/p/press-release`
- **THEN** both links open `https://published.example/journal/p/press-release` in a new tab

#### Scenario: A resource references another generation
- **WHEN** a local image source, CSS resource, or file or download link uses a `/p/` path for another generation
- **THEN** the build fails with `PREVIEW_RENDER_FAILED` and the resource is neither copied into the current preview nor emitted as a link to the other generation

#### Scenario: Lightbox original
- **WHEN** the site's image component opens a full-size original
- **THEN** that original is packaged and protected while the public media origin and public output remain unchanged
