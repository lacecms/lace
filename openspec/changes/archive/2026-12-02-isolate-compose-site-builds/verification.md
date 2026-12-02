# Verification

Local verification on 2026-12-02 used Docker Engine 29.8.2 and Docker Compose
v5.5.0 on an ARM64 host. The workspace used Node 24.22.1 and pnpm 12.21.0.
The builder images used Node 24.22.3 and pnpm 12.21.0.

| Image platform | Local image ID | Packaged interruption | Packaged Astro, Nginx and private SILO |
| --- | --- | --- | --- |
| linux/arm64 | sha256:6664adef8ba56b5dec6e288c45fc7b50d70cc67e18221a87f09813f7aaabe1d2 | Passed | Passed |
| linux/amd64 | sha256:f14a000e4caed0d17953c8a05d56717fd70fdcc00a02a77a9e54545259f4ddf8 | Passed | Passed |

The packaged interruption suite confirmed cleanup after coordinator restart and
executor loss, including detached descendants and temporary files. Its Nginx
fixture kept serving the last complete release until a valid retry.

The packaged VPS preview suite built a workspace input with a real frozen
install and Astro render. Both phases checked their mounts, identity,
credentials and staged files. The test kept a separate previous release and
checked public HTML, pointer and file digests during ready, failed and
interrupted preview work. It checked the private artifact manifest, file bytes
and Compose logs for credential and excluded-path markers. The next valid
publication became current.

A separate publication run completed real frozen installs and Astro builds
with a new cache, a warm cache and the cache volume absent. A mismatched
published version returned version_changed and preserved the current pointer.

The published 1.2.1 generator and builder image provided the prior Compose
deployment for the local managed-template rehearsal. The upgrade CLI rejected
a managed Compose conflict before applying the reconciled files. The rehearsal
kept the original project, release volume and populated cache. Nginx kept
serving the previous release during an unavailable executor and a build
shutdown. After the matched roles started with preview disabled, a new
publication switched the pointer and preserved the retained release.

## Checks

- Builder unit suite, build diagnostics and contracts.
- create-lace unit and packaged suites, resolved Compose models and the preview
  journey harness. The models covered repository, starter, external standalone
  and workspace, no-site, preview-disabled, development preview and backup
  overlay configurations.
- CLI backup and upgrade suites, including managed Compose conflict resolution.
- Packaged Node protected-preview journey and Compose preview acceptance.
  The generated local HTTPS and VPS entry points both activated and withdrew
  preview with the final builder image.
- Root typecheck, lint, formatting and OpenSpec strict validation.

Set `LACE_TEST_ISOLATED_BUILDER_IMAGE` to a locally built image and run
`pnpm --filter @lacecms/app-builder test:packaged`. For the `preview-vps`
project in `vitest.verification.config.mjs`, set `LACE_TEST_PREVIEW_BUILDER_IMAGE`
and `LACE_TEST_PREVIEW_S3_URL` to the image and a disposable loopback SILO
endpoint.
