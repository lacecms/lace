## 1. Architecture and maintenance boundaries

- [x] 1.1 Record EX8A and EX8B in the extensibility roadmap. Update deployment, security, REST and Admin architecture and record the decision on a separate runner and Cloudflare maintenance coordinator in an ADR. Verify the architecture index links and reconcile the proposal with the EX8A capture and recovery requirements.

## 2. Shared request, status and runner

- [x] 2.1 Add shared backup schemas, job admission and transition rules, the coordinator port, and the two protected routes. Cover session and permission failures, foreign origins, bearer credentials, invalid bodies, disabled/unavailable states and no-store responses. Verify generated OpenAPI and the shared client contracts.
- [x] 2.2 Implement the fixed `lace backup runner` entry, private configuration, per-installation host lock and journal, checked CLI result handling, and recovery bound to the recorded run. Test bad configuration, duplicate ownership, directory collisions, timeouts, partial output, interruption at each checkpoint and preservation of confirmed capture on resume failure. Run the existing packaged CLI create and restore regressions.
- [x] 2.3 Create the reusable coordinator conformance suite and exercise it against the shared admission and transition rules. Verify concurrent requests, key replay after reloading persisted state, stale preconditions, stale runner heartbeat, claimed generations and independent capture and recovery outcomes.

## 3. Managed Node and Compose

- [x] 3.1 Add the private Unix socket adapter, durable host coordinator and opt-in Compose overlay for repository and generated deployments. Run the shared coordinator suite and verify disabled-by-default startup, rejection of untrusted socket clients, narrow request validation, verified project and binding selection, and no Docker socket, archive mount or new public port in the serving stack.
- [x] 3.2 Add production API, dispatcher and builder drain handling and the host stop, capture and resume orchestration. Verify slow uploads and background work, a non-draining or abruptly stopped writer, container identity changes, a no-site deployment, pre-stopped services, and a runner restart with a capture container still present. Assert capture occurs only with the verified writer set stopped.

## 4. Managed Cloudflare

- [x] 4.1 Add the installation Durable Object, opt-in binding and class lifecycle configuration in the generated/packaged Worker, and the runner-only control path with its dedicated secret. Run the shared coordinator suite with actual local Durable Object storage. Verify state survives restart, control works during a D1 outage, ordinary credentials cannot use it, and the disabled Worker requires no new binding or secret.
- [x] 4.2 Gate request and scheduled entry points and their deferred work. Exercise concurrent requests, streaming and aborted uploads, deferred dispatch, authentication/maintenance writes, an orphaned permit, blocked cron, restart with a closed barrier and coordinator unavailability. Verify the writer fence never expires into a false drain and capture begins only after settlement. Compare enabled request overhead and existing D1 dispatch-budget checks.
- [x] 4.3 Add fixed remote runner preflight, live deployment and binding checks and managed capture through the D1 Export API and existing archive pipeline. Verify single-version selection, binding drift, redaction, lost initial acknowledgement, saved bookmark recovery, terminal export followed by download failure, stale ownership and resumption with queued work retained. Use controlled provider responses.

## 5. Settings experience

- [x] 5.1 Add the Backups section, the confirmation dialog and validated status queries through the existing admin client. Test no-run, disabled, unavailable, stale and terminal states, duplicate confirmation, response loss, reloading through maintenance, recovery after session expiry, and absent controls for unauthorized roles. Verify keyboard, live feedback, narrow screens and the existing axe acceptance.

## 6. Operational instructions and acceptance

- [x] 6.1 Document opt-in, runner setup, dedicated capture and control credentials, private output, maintenance effects, operator recovery and CLI restore in generated and public operations guides. Verify both target examples against the packaged paths. Verify upgrades preserve disabled-by-default behavior and consumer-owned Worker and Compose settings.
- [x] 6.2 Extend packaged acceptance to request backup through the actual authenticated Admin surface on generated Compose (site and CMS-only) and a local Worker with the controlled remote adapter. Verify the latest result across restart, the archived database and originals, restoration with the existing CLI, and resumed CMS and background work. Verify a failure path in each environment preserves the public release and returns actionable status.
- [x] 6.3 Deliver the exact-release owner staging sequence for the managed runner on disposable real D1/R2, including active writer drain, an interrupted export, service resumption and restore into isolated targets. Record real-account evidence separately and keep production Cloudflare qualification pending until the drill passes.
- [x] 6.4 Run narrow package, browser and packaged integration checks, then root `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm openapi:check` and `pnpm exec openspec validate ex08b-admin-backup-create --type change --strict`. Record runtime, fixture and real-account coverage.
