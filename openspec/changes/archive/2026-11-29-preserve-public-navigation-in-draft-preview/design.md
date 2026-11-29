## Context

`packages/astro/src/preview/html.ts` distinguishes anchors and image-map areas
from resource-bearing elements and passes CSS and `srcset` URLs to the
resource rewriter. In `urls.ts`, anchor classification calls the same local
path resolver that enforces generation scope for resource URLs. That call can
fail before the rewriter knows whether the anchor points to a page. The VPS
and Cloudflare runners use this same Astro render-output pass.

## Goals / Non-Goals

Keep the discrimination between page links, explicit downloads, linked files
and generated resources within `@lacecms/astro`. The runner and delivery layers
continue to own packaging, manifest enforcement and access checks. Site code
owns URL construction after the HTML and CSS build pass.

## Decisions

1. Classify anchor destinations before enforcing the resource boundary.
   `urls.ts` can derive a candidate inventory path without throwing or
   recording the use of an original. Keep the existing `download`, file
   suffix and emitted-asset checks for `<a>` and `<area>`. Match the current
   generation prefix exactly, including its trailing slash, and never peel
   off an arbitrary generation ID during inventory lookup. Ordinary page
   destinations follow the public URL resolver, which already handles query,
   fragment and base rebasing. A route lookup against Lace content would omit
   site-owned pages that Astro can render independently of the CMS.
2. Enforce generation scope in the resource rewriter. For every URL being
   rewritten as a resource, check the render origin and current generation
   prefix before accepting a local candidate or recording an original. Use the
   existing emitted-file and captured-original inventories and error messages.
   Resource-bearing HTML and CSS continue to use this strict path. Making the
   resource resolver permissive would let invalid references pass into the
   package. Moving the namespace or reserving `/p/` on the public site would
   require a routing contract change for a bug in preview HTML processing.
3. Verify both behaviors at the same boundary. Extend the adjacent HTML tests
   for classification and failure cases, and the existing packed Astro
   Chromium fixture for the based public link, local fragment and resource
   requests under each of its two generation prefixes. Assert link semantics
   through DOM attributes so formatting and attribute order are immaterial.

## Risks / Trade-offs

A page link can resemble a file link. Preserve existing file classification
and cover a generated linked asset alongside the ordinary `/p/` page path.
Ordinary public destinations can be built without a route inventory or a
network probe. Protection of private bytes still relies on the gateway's
session and manifest checks on every delivery request.

## Migration Plan

Use the updated `@lacecms/astro` package in the site source used by the preview
runner. Create a new preview to regenerate HTML after upgrading. Existing
artifacts follow their current lifecycle and the correction requires no data
migration. Rolling back the adapter restores the former rewriting behavior for
subsequent preview builds.
