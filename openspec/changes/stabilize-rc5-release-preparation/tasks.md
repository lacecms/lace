## 1. Fix the release toolchain and frozen install paths

- [x] 1.1 Pin each pnpm install in the API and builder Dockerfiles to the exact workspace version and extend release-model validation. Run the focused release model, lifecycle and artifact tests plus `pnpm release:check` to verify the checked-in pin and rejection of drift.
- [x] 1.2 Allow normal registry access during the frozen installs of the disposable package smoke and the consumer paths reached by exact-artifact acceptance. Preserve tarball overrides, source-resolution checks and pnpm policy verification. Run package-only preparation and the applicable starter and existing-site runs with fresh metadata caches and inspect the frozen-install results.
- [x] 1.3 Document the matching CI and image pnpm pin, registry metadata and fresh output directory retry in the release guide. Verify the commands against the implementation and run root typecheck, lint, format check and strict OpenSpec validation.

## 2. Verify the candidate artifacts

- [x] 2.1 Prepare a fresh full release from the reviewed clean RC5 revision using the pinned toolchain and an initially empty pnpm metadata cache. Run `release:verify` and confirm all sixteen tarballs and four image archives, successful AMD64 and ARM64 smoke checks and both builder pnpm versions.
- [x] 2.2 Align the packed restore/rotation and shared Node/Worker acceptance checks with the accepted REST authentication contract. Assert `401 AUTHENTICATION_REQUIRED` for missing or rejected credentials and preserve `403 AUTHORIZATION_DENIED` for authorization refusals. Verify the affected journeys before retrying the saved inventory.
- [x] 2.3 Resolve the exact workspace pnpm pin in the acceptance harness with Corepack and standalone pnpm. Verify the standalone resolver and run the packed starter and existing-site journeys with the Corepack launcher used in CI.
- [x] 2.4 Verify the published RC5 `acceptance:release` receipt against the saved package and image identities and record the exact inventory and receipt.

  On 2026-11-29, the repository's acceptance validator matched the published
  [receipt](https://github.com/lacecms/lace/releases/download/v0.1.0-rc5/acceptance.json)
  to the published
  [inventory](https://github.com/lacecms/lace/releases/download/v0.1.0-rc5/inventory.json).
  The inventory identifies source revision `bb3d17e813f504c2133a7664af0174c5e0a60cf0`,
  16 package archives and four platform images. The receipt records 23 passing
  journeys on `linux/arm64` from harness revision
  `bf7e51be84e8e0f460a75ed88a5f2054f36f5284` and image smoke coverage on both
  Linux platforms.

  - Inventory SHA-256 `2ee4978fe5bb562e0f3021c9001c8f2549a65ac97ad61f1dbd2064bd8bbf4c2d`.
  - Receipt SHA-256 `bf80d4057dc52087064a2e2806b8556ad64c5de6410e3694c2c8a6f587fe0f77`.

  On 2026-12-12 the owner accepted this evidence and closed task 2.4.
  The original run's initial pnpm metadata cache state is unknown. The owner
  waived a rerun for RC5 only. The cold-cache requirement for release tooling
  still applies.
