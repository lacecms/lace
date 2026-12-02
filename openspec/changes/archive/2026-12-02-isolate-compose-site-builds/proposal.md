## Why

In the shipped Compose builder, dependency hooks and Astro integrations inherit the container's filesystem. A read-only checkout exposes operator files, and the production release mount gives preview code write access to the site Nginx serves.

## What Changes

- Give the trusted builder exclusive access to the source mount and release writer. Execute project code with only staged inputs and job-specific permissions.
- Apply one credential-path policy to working-tree publication and pinned-commit preview staging. Keep local preview opt-in and publication priority.
- Update repository and generated Compose definitions together. Existing deployments need the matching builder image and Compose services. Preserve the existing release volume and pointer on upgrade.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [fixed-command-vps-builder](../../../specs/fixed-command-vps-builder/spec.md) — isolate executable build inputs from the checkout and reserve release promotion for trusted code.
- [astro-draft-preview](../../../specs/astro-draft-preview/spec.md) — enforce private preview execution throughout install, render and cleanup.
- [vps-composition](../../../specs/vps-composition/spec.md) — assign the existing persistent cache volume exclusively to the publication executor.

## Impact

An independent security correction outside the extensibility roadmap. The two findings share the same execution boundary. Applies to `apps/builder`, Compose examples, generated deployment templates, upgrade guidance and their acceptance suites. Governed by [architecture §§5 and 18](../../../../docs/architecture/deployment.md), [build-site-selection](../../../specs/build-site-selection/spec.md) and [vps-composition](../../../specs/vps-composition/spec.md). GitHub/Cloudflare builds, native development servers and the public build API are outside scope. Custom hooks that require direct checkout access, operator credentials or release writes are incompatible with this boundary.
