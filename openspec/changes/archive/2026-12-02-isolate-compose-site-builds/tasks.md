## 1. Stage only supported build inputs

- [x] 1.1 Align the publication and preview source policies and diagnostic sanitizers in the builder and domain. Extend the existing source, preview-source and diagnostics tests for nested operator files, TLS, environment-preparation remnants, dirty/tracked private files, public examples, existing exclusions and ordinary selected workspace assets. Check that safe-path errors still round-trip through the contracts package.
- [x] 1.2 Separate trusted staging and result import from the executable project phases in `apps/builder`. Verify unit fixtures for role and job binding, rejected links/special entries and invalid relative paths, and an unchanged current pointer after any failed result validation.

## 2. Run project code across the execution boundary

- [x] 2.1 Add the fixed publication executor role and private coordinator handoff. Keep the frozen install, direct Astro command, documented build environment, uncached fallback and existing cache size/eviction policy. Exercise real installs and builds with and without cache and confirm version mismatch never promotes.
- [x] 2.2 Route preview installs and renders through a separate executor. Keep pinned Git selection, detached input, generation claim, authoritative packaging and upload on their designated sides. Verify opt-in, dirty source refusal, authorized private preview, busy admission, publication priority and deadline behavior with existing preview suites.
- [x] 2.3 Fence all descendants and close the job handoff on cancellation, timeout, lost executor or coordinator restart. Extend packaged interruption tests to show a stale job cannot supply a later result, mutate a validated result or overlap a newly admitted job.

## 3. Ship and verify the Compose topology

- [x] 3.1 Update the builder image roles, repository and generated production/development preview Compose files, generated-template ownership and upgrade fixtures. Inspect resolved models for starter, external standalone/workspace, no-site, preview-disabled and local preview configurations. Check source, releases, cache, job storage, networks and credentials by role, including compatibility with the backup overlay.
- [x] 3.2 Run packaged Compose acceptance with synthetic private-file markers and legitimate workspace inputs. Verify from install and render that only the staged inputs are visible, and that credentials and private paths appear in no diagnostic or artifact. Seed distinct current and previous releases, check Nginx bytes, pointers and file digests during and after ready, failed and interrupted previews, then publish a valid new version. Exercise the isolation boundary in both supported Linux image variants.
- [x] 3.3 Update the builder guide, deployment architecture diagram and repository/generated upgrade instructions. Rehearse a managed-template upgrade using an existing release volume and cached build, including an override conflict, unavailable executor, disabled preview and recovery with builds held offline. Verify public serving throughout and successful publication after reconciliation.
- [x] 3.4 Run targeted builder, preview, generation and upgrade suites, followed by root `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate isolate-compose-site-builds --type change --strict`. Record the Compose acceptance results and versions.
