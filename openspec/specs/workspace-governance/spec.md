# Workspace Governance Specification

## Purpose

Defines the reproducible workspace and automated controls that preserve Lace's
package architecture while product capabilities are introduced incrementally.

## Requirements

### Requirement: Buildable declared workspace

The repository SHALL define a pnpm workspace containing every application and
package listed in architecture section 6, using strict ESM TypeScript target
configurations and explicit package public entry points. Each workspace member
SHALL be private at its initial version and SHALL expose types through its
declared public entry point. Third-party versions SHALL be centralized in the
root pnpm catalog and resolved by the committed lockfile.

#### Scenario: Clean workspace verification

- **WHEN** a contributor installs a clean checkout with `pnpm install --frozen-lockfile` and runs `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm test`
- **THEN** each command completes successfully through the workspace task graph without relying on unpublished product implementation

#### Scenario: Public package entry point

- **WHEN** a workspace member consumes another Lace package
- **THEN** it resolves that package through its declared package entry point and not through a relative source path or an undeclared deep import

### Requirement: Architecture dependency enforcement

The repository SHALL automatically reject cycles and imports that violate the
architecture section 6 dependency graph, including imports of Node-only APIs by
the portable `content` and `config` packages. The enforcement SHALL reject
cross-package source-path imports even when a TypeScript path alias or relative
path can otherwise resolve them in production modules. Test files
(`*.test.ts`, `*.test.tsx`) and modules under a workspace member's
`src/test-support/` directory SHALL be excluded from import-boundary and
re-export checks, and their imports SHALL NOT contribute edges to the
cycle-detection graph. This exclusion SHALL cover all imports, including
runtime-forbidden package dependencies, Node builtins and relative source or
fixture paths. All existing import rules and cycle detection SHALL continue
to apply to production modules. Admin source-structure checks SHALL remain
unchanged. Test files SHALL remain subject to their TypeScript, lint and test
execution gates.

Enforcement SHALL use a TypeScript source-level compatibility
checker. Dependency-cruiser SHALL NOT be installed, configured, or run while it
cannot parse the project-pinned TypeScript 7 baseline. The repository SHALL
document this deferral and replace the compatibility checker with
dependency-cruiser only after a dependency-cruiser release supports that
baseline without lowering the TypeScript version.

#### Scenario: Permitted dependency

- **WHEN** a package imports another package along an architecture-permitted edge through its public entry point
- **THEN** the dependency-boundary verification passes

#### Scenario: Forbidden dependency fixture

- **WHEN** the dependency-boundary verification evaluates the committed fixture containing a forbidden package import
- **THEN** it fails that fixture and reports the boundary violation

#### Scenario: Circular dependency

- **WHEN** workspace package imports form a cycle
- **THEN** the dependency-boundary verification fails before the change can pass local verification or CI

#### Scenario: Dependency-cruiser compatibility deferral

- **WHEN** the workspace is installed with the project-pinned TypeScript 7 baseline
- **THEN** no dependency-cruiser dependency or CI invocation is present, the TypeScript source-level compatibility checker enforces the same required boundaries, and the documented follow-up condition names TypeScript 7 parser support

#### Scenario: Test imports are excluded

- **WHEN** a `*.test.ts`, `*.test.tsx` or `src/test-support/**` module imports the test runner, Node builtins, a package outside its runtime dependency graph or a relative source or fixture path
- **THEN** import-boundary verification skips that module and adds none of its imports to the cycle-detection graph

#### Scenario: Astro integration tests use content and component fixtures

- **WHEN** Astro test files import `@lacecms/content`, components from `registry/` or local `test-fixtures/` outside `src/`
- **THEN** those imports are excluded from import-boundary verification without changing the Astro runtime dependency graph

#### Scenario: Production imports retain enforcement

- **WHEN** a production module contains an otherwise forbidden import or production import edges form a cycle
- **THEN** dependency-boundary verification still fails, regardless of the test-file exclusion

### Requirement: Consistent local and CI quality gates

The repository SHALL provide root commands for the documented build, typecheck,
lint, test, and OpenSpec validation gates. CI SHALL install with the committed
lockfile and execute those same root commands, format checking, and lockfile and
cache-integrity checks. CI MAY execute the constituent test suites in separate
jobs when their combined coverage matches the root test command. The strict
OpenSpec validation command SHALL validate all active and accepted specifications
without interactive prompts. The root lint command SHALL fail when Oxlint
reports any warning in any workspace member.

CI SHALL expose one aggregate `CI / quality` check that passes only after all
required jobs succeed. Independent checks SHALL run without depending on the
success of unrelated checks. Jobs that consume workspace build outputs SHALL
use the outputs from the same workflow run. Retrying a failed test job SHALL
allow it to reuse a successful build from an earlier attempt of that run.

#### Scenario: CI quality gate

- **WHEN** a pull request or push triggers the repository CI workflow
- **THEN** CI uses the exact pinned Node and pnpm baseline, performs a frozen-lockfile installation, and fails if any required local quality command fails

#### Scenario: Invalid specification

- **WHEN** an active or accepted OpenSpec artifact violates strict validation rules
- **THEN** the root OpenSpec validation command and CI fail with the validation result

#### Scenario: Lint warning is introduced

- **WHEN** a change leaves an unused variable or any other Oxlint warning in a workspace member
- **THEN** the root lint command fails naming the file and rule

#### Scenario: Test suites are partitioned

- **WHEN** CI runs the test gate through parallel jobs
- **THEN** each source, packaged, and root test selected by the local root test command belongs to exactly one test partition and runs with the same assertions and fixtures

#### Scenario: One test partition fails

- **WHEN** one test partition fails and the developer retries its job in the same run
- **THEN** other test partitions finish independently, the failed partition and aggregate check run again, and successful prerequisites and independent quality jobs retain their results

#### Scenario: A required job fails or is skipped

- **WHEN** a required job fails, is cancelled, or is skipped
- **THEN** the aggregate quality check cannot report success

#### Scenario: A job needs built outputs

- **WHEN** a job consuming workspace build outputs runs or retries after the build job succeeded
- **THEN** it uses the outputs of that build for the same checked-out revision and does not rebuild the workspace

### Requirement: Local development operations have stable root commands

The workspace SHALL expose documented root commands to start the Node local
development stack, stop it, view its logs, run its smoke check, and explicitly
reset its named local data. The start, stop, log, and smoke commands SHALL
delegate to the same declared local topology rather than duplicating service
configuration. The reset command SHALL require an explicit destructive command
name and SHALL not run as part of ordinary start, stop, test, build, or quality
commands.

#### Scenario: A contributor uses the standard local lifecycle
- **WHEN** a contributor invokes the documented root start, stop, log, or smoke
  command
- **THEN** the command targets the same declared local development topology and
  reports a clear success or failure outcome

#### Scenario: Ordinary development commands are run
- **WHEN** a contributor runs an ordinary start, stop, test, build, lint,
  typecheck, or format command
- **THEN** no local database or object-store data are deleted implicitly

### Requirement: Site-rendering packages stay framework-neutral
The dependency-boundary verification SHALL permit the render core to import only the content package and its own modules, rejecting UI-framework, Node built-in, SDK, contract, and other third-party imports. It SHALL permit the SDK to import only the contracts package, its validation library, and its own modules, so the published-site loader cannot import a UI framework or Node-only API.

#### Scenario: Render core imports a framework
- **WHEN** a render core source file imports `astro`, `react`, a Node built-in, or `@lacecms/sdk`
- **THEN** the dependency-boundary verification fails and names the forbidden import

#### Scenario: Render core imports content
- **WHEN** a render core source file imports `@lacecms/content`
- **THEN** the dependency-boundary verification passes

#### Scenario: SDK imports a framework
- **WHEN** an SDK source file imports `astro` or a Node built-in
- **THEN** the dependency-boundary verification fails and names the forbidden import

### Requirement: The Astro adapter stays a thin framework binding
The dependency-boundary verification SHALL scan the frontmatter of `.astro` components as well as TypeScript sources and SHALL resolve package subpath imports to their package. It SHALL permit the Astro adapter to import only the render core, the SDK, `astro` and its `astro:` virtual modules, Node builtins through the `node:` scheme, its own modules, and `parse5` only within its server-only preview HTML transformation module; it SHALL reject Node builtins imported without the `node:` scheme, SHALL reject adapter re-exports of any Lace package, and SHALL permit the reference site to import only the adapter, render core, SDK, and content packages among Lace packages.

#### Scenario: Adapter imports content directly
- **WHEN** an adapter source or component imports `@lacecms/content`
- **THEN** the dependency-boundary verification fails and names the forbidden import

#### Scenario: Adapter re-exports the render core
- **WHEN** an adapter module contains `export { defineBlockMap } from "@lacecms/render"`
- **THEN** the dependency-boundary verification fails and names the re-export

#### Scenario: Reference site component imports the adapter subpath
- **WHEN** a reference-site `.astro` component imports `@lacecms/astro/LaceBlocks.astro`
- **THEN** the import counts as the permitted `app-site -> astro` edge

#### Scenario: Adapter uses the image pipeline and a build cache
- **WHEN** an adapter component imports `astro:assets` and an adapter module imports `node:fs/promises`
- **THEN** the dependency-boundary verification accepts both imports

#### Scenario: Adapter imports a bare Node builtin
- **WHEN** an adapter module imports `fs/promises`
- **THEN** the dependency-boundary verification fails and names the forbidden import

#### Scenario: Preview HTML parsing is isolated
- **WHEN** the server-only preview HTML transformation module imports `parse5`
- **THEN** the boundary check accepts it, while the same dependency in an Astro component or other adapter module is rejected

### Requirement: Documentation is an isolated private workspace application

The repository SHALL declare `@lacecms/app-docs` as a private application in the existing pnpm/Turborepo workspace. Its build, typecheck, lint and relevant verification SHALL participate in root quality commands and CI with pinned catalog/lockfile dependencies and the existing Node/pnpm baseline. It SHALL NOT be included in public npm package inventories or CMS/builder runtime images. It SHALL NOT import Lace runtime packages or be imported by CMS applications/packages; documentation infrastructure SHALL NOT introduce a new CMS runtime dependency edge. Boundary checks SHALL recognize and enforce this application boundary. Oxlint/Oxfmt SHALL remain the configured lint/format tools.

#### Scenario: Clean root checks
- **WHEN** frozen dependencies are installed and the existing root quality commands are run
- **THEN** documentation tasks participate successfully without starting CMS services and public artifact inventories remain unchanged

#### Scenario: Runtime coupling
- **WHEN** a docs source imports a Lace runtime package or a CMS member imports the docs application
- **THEN** boundary verification fails and identifies the forbidden dependency

#### Scenario: Documentation-only dependency
- **WHEN** a static documentation dependency is added
- **THEN** it is pinned through the workspace policy and does not enter published CMS runtime manifests or images

### Requirement: MCP package remains a portable transport adapter
The workspace SHALL provide `@lacecms/mcp` as a portable adapter depending only
on the application, contracts and domain Lace packages and its declared
protocol/schema dependencies. It SHALL NOT import server HTTP handlers, database
or auth-provider implementations, platform packages, browser UI, configuration
loaders or Node-only APIs. Platform composition packages SHALL be permitted to
import MCP and inject a runtime-neutral handler into the server. The application
SHALL remain independent of REST contracts, Hono, MCP SDK, Better Auth, Drizzle
and runtime adapters. Shared DTO validation/serialization SHALL remain in
contracts, while business behavior and use-case orchestration SHALL remain in
application/domain. The repository's boundary checker SHALL enforce these
edges, reject cycles and reject cross-package source imports. Release tooling
SHALL include the new package with its declared public entry point and pinned
catalog dependencies.

#### Scenario: Portable MCP import
- **WHEN** the MCP adapter imports shared application operations and contract projections through public package exports
- **THEN** dependency checks pass and both runtime bundles can consume it

#### Scenario: MCP bypasses the application boundary
- **WHEN** a boundary fixture imports a database, platform implementation, server handler or Node-only API from MCP
- **THEN** the dependency check rejects it

#### Scenario: Application imports a transport schema
- **WHEN** an application boundary fixture imports a REST contract or MCP SDK
- **THEN** the existing forbidden-edge check continues to reject it

### Requirement: Root scripts and script files reference each other completely

Every `node scripts/<file>` target of a root `package.json` script SHALL exist, and every file under `scripts/` (excluding `scripts/fixtures/`) SHALL be referenced by a root `package.json` script, another script, a CI workflow, a Dockerfile or a test. A repository test SHALL enforce both directions so that an orphaned or dangling script fails the root test command. Root scripts, script files, acceptance stage names, result directories and verification environment variables SHALL be named by what they run or verify and SHALL NOT encode a prerelease number or roadmap step identifier. `DEVELOPMENT.md` SHALL catalog every root script with its group, when to run it and the files it runs: every `node scripts/<file>` target of the script SHALL appear in its catalog row, and every repository source path the row names SHALL exist; build outputs under a `dist/` directory are exempt because they exist only after a build.

#### Scenario: Script file loses its last reference
- **WHEN** a contributor deletes the only root script, workflow step or import that referenced a file under `scripts/`
- **THEN** the root test fails naming the orphaned file

#### Scenario: Root script points at a deleted file
- **WHEN** a root `package.json` script names a `scripts/` file that does not exist
- **THEN** the root test fails naming the script

#### Scenario: Catalog is incomplete
- **WHEN** a root script is added without a catalog row in `DEVELOPMENT.md`
- **THEN** the root test fails naming the uncataloged script

#### Scenario: Catalog row omits a script target
- **WHEN** a root script gains a `node scripts/<file>` step that its catalog row does not name, or a row names a path that does not exist
- **THEN** the root test fails naming the script and the path

### Requirement: Internal documentation is indexed and link-checked

The repository SHALL keep an index of internal documentation (`docs/README.md`) listing every Markdown file under `docs/`, including archived roadmaps, with a status of `authoritative`, `internal note` or `historical` and the architecture section or capability it details, and an ADR index (`docs/adr/README.md`) listing every ADR by number, title and status. Relative Markdown links in the root `README.md`, `DEVELOPMENT.md`, `AGENTS.md`, `backlog.md` and every file under `docs/` SHALL resolve to an existing file or directory. A repository test SHALL fail when a link target is missing, when a `docs/` file has no index row, or when an ADR has no ADR-index row. Verification run records, per-release readiness narratives and other evidence of completed work SHALL NOT be stored under `docs/`; the archived OpenSpec changes, archived roadmaps and ADRs are the repository's history.

#### Scenario: Document is deleted or moved
- **WHEN** a contributor deletes or moves a file under `docs/` and another document still links to its old path
- **THEN** the root test fails naming the linking document and the missing target

#### Scenario: Document is added without an index row
- **WHEN** a new Markdown file is added under `docs/` or `docs/adr/` without an index row
- **THEN** the root test fails naming the file

#### Scenario: Index is complete
- **WHEN** every `docs/` file and ADR has an index row and every relative link resolves
- **THEN** the root test passes

### Requirement: Package tests run from source and packaged output separately

Each workspace member's `test` command, including the admin application's
unit tests, SHALL run its tests against TypeScript source and SHALL NOT depend
on any build task. Every `@lacecms/*` specifier, including every declared
subpath export, SHALL resolve to source through a `@lacecms/source` export condition
that the target package declares in its own manifest. Test runners and test
type-checking SHALL enable that condition. Production builds, development
servers, production type-checking and packaged-output tests SHALL NOT enable
it. Every package export whose target is compiled output SHALL list the
`@lacecms/source` condition first, naming the existing source module that the target
is built from. The boundary checker SHALL fail, naming the package and
export, when that condition is missing, not first, or names a missing file.
Test files SHALL be TypeScript and SHALL be type-checked by the member's
`typecheck` command. Test and type-test projects SHALL type-check against
source without built output. The only permitted exceptions are legacy test
files listed in the typecheck-exception baseline, and that baseline SHALL only
shrink. Each published package SHALL keep at least one packaged-output test
that imports its built entry point (and every declared subpath export) and
asserts the exact public export list. Packaged-output tests SHALL run under a
separate `test:packaged` command that depends on the package's build and its
dependencies' builds. The root test command SHALL run both kinds. Tests SHALL
import other Lace packages through their declared package specifiers as the
repository convention. The boundary checker SHALL NOT enforce import
restrictions inside excluded test files or test-support modules; source
tests SHALL still run without built output. Tests MAY import registry
components and local test fixtures through relative paths.

#### Scenario: Package test on a clean checkout
- **WHEN** a contributor runs one package's `test` command on a checkout with no `dist/` directories
- **THEN** the tests run against source and pass without building any package

#### Scenario: Admin unit tests on a clean checkout
- **WHEN** a contributor runs `pnpm --filter @lacecms/app-admin test` on a
  checkout with no `dist/` directories
- **THEN** the admin unit tests resolve `@lacecms/content`,
  `@lacecms/contracts` and the `@lacecms/test-utils` subpaths from source and
  pass

#### Scenario: Test typecheck on a clean checkout
- **WHEN** a contributor type-checks a member's test or type-test project on a
  checkout with no `dist/` directories
- **THEN** sibling packages resolve to source and the check passes without
  building any package

#### Scenario: A new subpath export lacks its source condition
- **WHEN** a package adds an export whose target is compiled output without a
  first `@lacecms/source` condition naming an existing source module
- **THEN** the boundary check fails naming the package and the export

#### Scenario: Production consumers keep compiled output
- **WHEN** a package is built, the admin development server or production
  build runs, or a packaged-output test imports a package
- **THEN** resolution ignores the `@lacecms/source` condition and uses compiled output

#### Scenario: Packaged export list drifts
- **WHEN** a package's build omits or renames a public export
- **THEN** that package's packaged-output test fails naming the missing or unexpected export while its source tests still pass

#### Scenario: Source test relies on built output
- **WHEN** a source test requires a `dist/` file instead of source and runs on a checkout without built output
- **THEN** the source-test gate fails because the built file is unavailable; the boundary checker does not inspect the excluded test imports

#### Scenario: Unlisted test disables type checking
- **WHEN** a test file that the typecheck-exception baseline does not list disables type checking
- **THEN** the boundary check fails before the package's typecheck can silently skip the file

### Requirement: Workspace source and test files stay within a size limit through a shrinking baseline

The boundary checker SHALL fail when a covered file exceeds 1,000 physical lines, including blank lines and without counting a final newline as an extra line. A covered file is a production source file already scanned under a workspace member's `src/`, a `*.test.ts`, `*.test.tsx`, `*.type-test.ts` or `*.type-test.tsx` file under that root, or a `*.test.js`, `*.test.cjs` or `*.test.mjs` file under that root, including packaged-output tests. Non-test helpers under `src/test-support/` and tests outside workspace members' `src/` trees remain outside the size check. Test coverage by the size check SHALL leave the dependency graph, layout, JavaScript allowlist and typecheck exception rules intact.

A covered file above the limit SHALL pass only when `scripts/oversized-source-baseline.json` lists it with a recorded line count and the file is at or under that count. A baseline entry SHALL fail the check, naming the entry, when the file is absent, is outside the covered paths or is within the limit. A repository without the baseline file SHALL be checked against an empty baseline. Architecture §6 and `AGENTS.md` SHALL document the source layout convention and limit, including domain directories, entry points at the `src/` root, one responsibility per file, no subdirectory barrels and tests beside their module.

#### Scenario: File reaches the limit

- **WHEN** a covered production source file or test file has exactly 1,000 physical lines and has no baseline entry
- **THEN** the size check passes

#### Scenario: New oversized file

- **WHEN** a covered production source file, workspace test, type test or packaged-output test reaches 1,001 physical lines and has no baseline entry
- **THEN** the size check fails naming the file, its current count and the limit

#### Scenario: Baselined file grows

- **WHEN** a covered file listed in the baseline grows past its recorded line count
- **THEN** the size check fails naming the file, its recorded count and its current count

#### Scenario: Baselined file shrinks but stays oversized

- **WHEN** a covered file loses lines and stays above 1,000 lines at or below its recorded count
- **THEN** the size check passes

#### Scenario: Split leaves a stale baseline entry

- **WHEN** a baselined file is deleted, moves outside the covered paths or is reduced to 1,000 lines or fewer while its baseline entry remains
- **THEN** the size check fails naming the stale entry

#### Scenario: Standalone verification or test-support helper exceeds the limit

- **WHEN** a non-test helper under `src/test-support/` or a standalone verification test outside workspace member source roots exceeds 1,000 lines
- **THEN** the size check passes without a baseline entry

### Requirement: Test typecheck exceptions are limited by a shrinking baseline

The boundary checker SHALL fail when a source file under a workspace member's `src/` disables type checking with a `@ts-nocheck` directive and a committed typecheck-exception baseline does not list that file. A baseline entry SHALL itself fail the check, naming the entry, when its file no longer exists or no longer carries the directive, so that typing a file removes its entry in the same change. Modules under `src/test-support/` and production modules SHALL NOT be listed in the baseline, and a listed entry for such a module SHALL fail the check. A repository without a baseline file SHALL be checked against an empty baseline. Contributor documentation SHALL name the baseline as the inventory of remaining exceptions.

#### Scenario: New exception is added
- **WHEN** a contributor adds `// @ts-nocheck` to a test file that the baseline does not list, including a test companion created by splitting a baselined file
- **THEN** the boundary check fails naming the file

#### Scenario: Typed file leaves a stale entry
- **WHEN** a baselined test file is deleted or no longer carries the directive while its baseline entry remains
- **THEN** the boundary check fails naming the stale entry

#### Scenario: Shared test helper disables type checking
- **WHEN** a module under `src/test-support/` carries the directive, whether or not the baseline lists it
- **THEN** the boundary check fails naming the module

#### Scenario: Baselined legacy test
- **WHEN** a test file listed in the baseline carries the directive
- **THEN** the boundary check passes

### Requirement: Module graphs inside workspace members are acyclic and follow declared layouts

The boundary checker SHALL build, for each workspace member, a graph of relative imports and re-exports between production modules under `src/`, including type-only imports, and SHALL fail on a cycle, naming the files on the cycle. Cycles that existed when this requirement was adopted SHALL pass only while each of their strongly connected components is a subset of a component recorded in a committed cycle baseline. A baseline component that no longer forms a cycle in the current graph SHALL fail the check as stale. A committed layout declaration SHALL list the packages that have adopted the architecture section 6 domain-directory layout and, for each such package, the directories each directory may import. For a declared package the checker SHALL fail when a module imports a module in an undeclared direction, when a subdirectory contains an `index` module, when a production module at the `src/` root is neither a package entry declared by the manifest `exports` or `bin` fields nor a process entry named in a committed root-entry list, or when the entry point's `Directory dependencies:` header names a directory set that differs from the declaration. The root-entry list SHALL give a reason for each module, naming what starts it directly (for example Node, a container command or a Compose service); an entry SHALL fail the check when its file no longer exists or is not a `src/` root module of a declared package. A committed exemption list SHALL record, with a reason, each package that deliberately keeps a flat `src/` because it has a single concern. An exemption SHALL fail the check when it names a path that is not a workspace member, when the same package is also declared in the layout declaration, or when the package has a `src/` subdirectory other than `test-support/`. Test files and modules under `src/test-support/` SHALL remain excluded from these graphs. Admin layer and slice structure checks SHALL remain unchanged, and the cycle rule SHALL also apply to `apps/admin` production modules.

#### Scenario: Type-only import closes a cycle
- **WHEN** two production modules of one package import each other, one of them through `import type`
- **THEN** the boundary check fails naming both files

#### Scenario: Baselined legacy cycle
- **WHEN** a package's only cycle lies within a strongly connected component recorded in the cycle baseline
- **THEN** the boundary check passes

#### Scenario: Legacy cycle grows
- **WHEN** a new module joins a baselined cycle so its strongly connected component is no longer a subset of the recorded component
- **THEN** the boundary check fails naming the new component

#### Scenario: Broken cycle leaves a stale entry
- **WHEN** a recorded component no longer contains a cycle in the current graph
- **THEN** the boundary check fails naming the stale baseline entry

#### Scenario: Import against the declared direction
- **WHEN** a module in a lower directory of a declared package imports a module in a directory that the declaration does not permit
- **THEN** the boundary check fails naming the importing file, the imported file and the forbidden directory edge

#### Scenario: Subdirectory barrel
- **WHEN** a declared package adds an `index` module inside a subdirectory of `src/`
- **THEN** the boundary check fails naming the barrel

#### Scenario: Extra root module
- **WHEN** a declared package adds a production module at its `src/` root that no `exports` or `bin` entry and no root-entry list entry names
- **THEN** the boundary check fails naming the module

#### Scenario: Listed process entry
- **WHEN** a declared application keeps a module at its `src/` root that a container command starts directly and the root-entry list names it with a reason
- **THEN** the boundary check passes and the module may import any directory of its package

#### Scenario: Stale or misplaced root entry
- **WHEN** the root-entry list names a module that was deleted, that sits inside a subdirectory, or that belongs to a package absent from the layout declaration
- **THEN** the boundary check fails naming the entry

#### Scenario: Entry header drifts from the declaration
- **WHEN** a declared package adds a directory or its entry header names a directory set different from the declaration
- **THEN** the boundary check fails naming the package and the differing directories

#### Scenario: Exempt package stays flat
- **WHEN** a package listed in the exemption list keeps every production module at its `src/` root
- **THEN** the boundary check passes without a layout declaration for that package

#### Scenario: Exempt package gains a directory
- **WHEN** a package listed in the exemption list adds a `src/` subdirectory other than `test-support/`
- **THEN** the boundary check fails naming the package and the directory, so the package must adopt the layout instead

#### Scenario: Package both declared and exempt
- **WHEN** the exemption list names a package that the layout declaration also lists, or a path that is not a workspace member
- **THEN** the boundary check fails naming the exemption entry

### Requirement: Verification runners and documentation name existing workspace tests

Every workspace test path that a root verification runner passes to a test command or that a root verification Vitest configuration includes SHALL exist, and every package filter a runner names SHALL resolve to a workspace member. Maintained Markdown documentation (the root `README.md`, `DEVELOPMENT.md` and `docs/`, excluding archived documents and the active roadmap, which record history) SHALL name only existing workspace test paths in code references and only existing configurations in Vitest `--config` arguments. A repository test SHALL fail naming each missing path or unknown filter. Verification phases that execute a workspace package's tests SHALL run them through that package's own source or packaged test configuration, so that a phase executes the same test cases with the same module resolution as the package's `test` or `test:packaged` command.

#### Scenario: Test file is renamed
- **WHEN** a contributor renames or splits a test file that a verification phase or verification Vitest project names
- **THEN** the root test fails naming the runner or configuration and the missing path

#### Scenario: Documentation names a removed configuration
- **WHEN** maintained documentation shows a Vitest `--config` argument or a workspace test path that does not exist
- **THEN** the root test fails naming the document and the missing path

#### Scenario: Package suite runs inside a verification phase
- **WHEN** a security, cross-runtime or operations phase runs a package's tests
- **THEN** the tests resolve workspace imports exactly as that package's `test` or `test:packaged` command does, and the phase report records the executed cases

### Requirement: Type tests run in the package typecheck gate

Every workspace member that defines a type-test TypeScript project SHALL type-check it in its `typecheck` command, so that the root typecheck gate fails when an expected type error disappears or an unexpected one appears. A repository test SHALL fail naming each member whose type-test project is not part of its `typecheck` command.

#### Scenario: Expected type error stops occurring
- **WHEN** a change makes a `@ts-expect-error` assertion in a package's type tests unused
- **THEN** the root typecheck gate fails

#### Scenario: Type-test project is not gated
- **WHEN** a member has a type-test project that its `typecheck` command does not run
- **THEN** the root test fails naming the member

### Requirement: Test helpers are typed, shared and unpublished

Shared test helpers SHALL be TypeScript modules under a member's
`src/test-support/` or exported by `@lacecms/test-utils`, and SHALL be
type-checked. A non-test `.mjs` or `.js` module under a member's `src/`, and a
JavaScript test file under a member's `src/` other than a
`*.packaged.test.mjs` packaged-output test, SHALL fail the boundary check
unless an explicit, documented list names it. Every list entry SHALL give its
reason: a production script run by plain Node or a framework configuration, a
helper that a later roadmap session converts, or a test whose subject is
itself an untyped listed module. A list entry SHALL fail the check when its
file no longer exists. A module under `src/test-support/` SHALL NOT be
listed. Plain-Node consumers of a TypeScript test helper SHALL import it
through Node's built-in type stripping on the supported Node version, so a
helper SHALL use only erasable TypeScript syntax.

`@lacecms/test-utils` SHALL provide the actor fixtures (one builder per role
and a delegated-authority builder) and typed partial port fakes for every
member that may depend on it. A partial fake SHALL satisfy its port type
without a type assertion, and calling an unimplemented member SHALL throw an
error naming the port and the member. Members that `@lacecms/test-utils`
depends on SHALL keep their fixtures in package-local typed test-support. No
test-support module SHALL define its own copy of an actor fixture that
`@lacecms/test-utils` provides.

Node integration and product tests SHALL open runtimes through one Node
runtime test harness. The harness SHALL own the test actor resolver and test
settings, and SHALL run against either the source or the compiled runtime
module that the caller passes. Packages SHALL publish no test-only export: a
test-only package subpath SHALL resolve only through the `@lacecms/source` condition,
and release preparation SHALL omit it from the packed manifest.

#### Scenario: A new untyped helper is added
- **WHEN** a contributor adds a non-test `.mjs` module under a member's `src/`
  that the list does not name
- **THEN** the boundary check fails naming the file

#### Scenario: A new JavaScript source test is added
- **WHEN** a contributor adds a `*.test.mjs` file under a member's `src/` that
  is not a `*.packaged.test.mjs` packaged-output test and that the list does
  not name
- **THEN** the boundary check fails naming the file

#### Scenario: A listed JavaScript test
- **WHEN** the list names a JavaScript test file with the reason that it tests
  an untyped listed module
- **THEN** the boundary check passes

#### Scenario: Packaged-output tests stay JavaScript
- **WHEN** a member keeps `*.packaged.test.mjs` files under `src/`
- **THEN** the boundary check passes without listing them

#### Scenario: A plain-Node script uses the D1 harness
- **WHEN** the durable-restart child process, a plain Node script, imports the
  TypeScript D1 test harness
- **THEN** the harness loads through type stripping and the restart test
  passes as before

#### Scenario: A partial fake meets an unexpected call
- **WHEN** a test builds a partial security-port fake that implements only
  the setup operation, and the code under test calls the session operation
- **THEN** the call throws an error naming the port and the session operation,
  and the fake needed no type assertion

#### Scenario: Packaged product tests use the compiled runtime
- **WHEN** a packaged-output product test opens a runtime through the Node
  harness, passing the compiled platform module
- **THEN** the runtime under test is the compiled one, and a source product
  test passing the source module runs the same scenario against source

#### Scenario: The test actor subpath is not published
- **WHEN** release preparation packs `@lacecms/platform-node`
- **THEN** the packed manifest exports no test subpath, and importing
  `@lacecms/platform-node/test` without the `@lacecms/source` condition fails as an
  unexported path

### Requirement: Source test caching follows dependency edges

The cached result of a member's source `test` task SHALL depend on that
member's own files, the files of the workspace members it depends on
(including development dependencies), and the shared test configuration. It
SHALL also depend on any repository file outside those members that its
tests read, declared as an input of that member only. A change to a member
that is not in the dependency closure SHALL NOT invalidate the cached result.

#### Scenario: A dependency's source changes
- **WHEN** a source file of `@lacecms/content` changes
- **THEN** the source `test` task hash of `@lacecms/contracts`, which depends
  on it, changes

#### Scenario: An unrelated package changes
- **WHEN** a source file of `@lacecms/cli` changes
- **THEN** the source `test` task hash of `@lacecms/content` stays the same

#### Scenario: A test reads a repository fixture
- **WHEN** a file under the block registry changes
- **THEN** the source `test` task hash of `@lacecms/astro`, whose tests compile
  registry components, changes

### Requirement: Architecture documentation is a guarded domain directory

The repository SHALL keep its architecture in `docs/architecture/`: a `README.md` that holds the document purpose, product goals, scope, principles and a section map, plus one Markdown file per domain. Architecture sections SHALL keep their numbers §1–§26 as stable identifiers, each section SHALL appear in exactly one file, and the section map SHALL name, for every section number, the file that holds it. Architecture files other than `history.md` SHALL describe current behavior only: roadmap change and session codes (for example `CE7D`, `SM5`, `LIST1`, `CQ1`, `MCP2`, `RF5B`) and step numbers SHALL NOT appear in them outside ADR or archive link targets; `history.md` SHALL map each such code to its archived change. The decisions section SHALL point to the ADR index instead of restating decisions. The root architecture check SHALL warn without failing when the directory exceeds 3,000 nonblank lines outside fenced Mermaid blocks, and SHALL fail when any file exceeds 600 lines outside fenced Mermaid blocks, including blank lines. Whitespace-only lines count as blank; diagram fences and their contents do not count in either measure. The check SHALL report the measured count and threshold in each size diagnostic. The architecture SHALL contain a Mermaid table diagram that names every table defined by the Drizzle schema of `@lacecms/db`, the primary-key columns of each table and every foreign-key relation between tables. A root repository test SHALL fail, naming the offending item, when a schema table, primary-key column or foreign-key relation is missing from the table diagram, when the diagram names a table, primary key or relation the schema does not define, when a change code appears outside `history.md`, when the section map and the section headings disagree, or when a per-file size limit is exceeded.

#### Scenario: A new Drizzle table is not added to the diagram

- **WHEN** a change adds a table to the `@lacecms/db` schema without adding it to the architecture table diagram
- **THEN** the root architecture test fails and names the missing table

#### Scenario: A foreign key changes without the diagram

- **WHEN** a schema change adds or removes a foreign key and the table diagram keeps the old relations
- **THEN** the root architecture test fails and names the missing or stale relation

#### Scenario: A change code returns to the architecture body

- **WHEN** an architecture file other than `history.md` mentions a roadmap code such as `CE7D` in a heading or prose
- **THEN** the root architecture test fails and names the file, line and code

#### Scenario: A section moves without the map

- **WHEN** a section heading is moved to another file, renumbered or removed and the `README.md` section map is unchanged
- **THEN** the root architecture test fails and names the section

#### Scenario: Directory review threshold is crossed

- **WHEN** the directory has 3,001 nonblank lines outside Mermaid blocks and no file exceeds its limit
- **THEN** the root architecture check reports a warning with the measured count and threshold and succeeds

#### Scenario: Directory is at its review threshold

- **WHEN** the directory has 3,000 nonblank lines outside Mermaid blocks
- **THEN** the size check emits no directory warning

#### Scenario: The architecture grows past its ceiling

- **WHEN** a file has 601 lines outside Mermaid blocks, including blank lines
- **THEN** the root architecture check fails and names the file, measured count and limit

#### Scenario: A file is at its limit

- **WHEN** a file has 600 lines outside Mermaid blocks, including blank lines
- **THEN** the per-file size check accepts it

#### Scenario: Diagrams and whitespace are counted consistently

- **WHEN** a file contains a fenced Mermaid diagram, blank lines and whitespace-only lines
- **THEN** neither count includes the diagram or its fences; the directory count excludes blank and whitespace-only lines while the file count includes them

### Requirement: Test titles describe behavior

Test and suite titles in maintained repository test files SHALL describe the behavior exercised rather than encode roadmap change or session identifiers. A root repository test SHALL check literal and static portions of template-literal titles supplied to test and suite declarations, including parameterized and modifier forms, in root tests and workspace source, packaged and browser tests. It SHALL report the file and offending title when it finds a roadmap identifier. It SHALL distinguish identifiers as whole tokens, including the project's numbered roadmap families and their optional session letters, from ordinary words. Release coordinates and roadmap identifiers used as test data, historical documentation, comments or non-title strings SHALL NOT cause a failure.

#### Scenario: Roadmap code in a title
- **WHEN** a maintained test declares a title containing a roadmap identifier such as `CE9A`, `LIST1`, or `SM1`
- **THEN** the root test fails and identifies the file and title

#### Scenario: Parameterized and template titles
- **WHEN** a parameterized or modified test or suite has a roadmap identifier in a literal or static template portion of its title
- **THEN** the root test reports it

#### Scenario: Relevant identifiers outside titles
- **WHEN** a test uses a release coordinate or roadmap identifier as data or a comment, or a descriptive title contains an ordinary word
- **THEN** the naming guard does not report that occurrence

### Requirement: Required CI exercises a bounded Admin browser suite

Every pull request and main push covered by the quality workflow SHALL run a local Chromium Admin smoke suite using the pinned toolchain and same-run build outputs. It SHALL exercise block authoring, reordering and saving plus role-restricted publication and isolation of a later draft. It SHALL require no production data, service credentials or opt-in label.

#### Scenario: The editor works for both roles

- **WHEN** the required browser cases pass with the local fixtures
- **THEN** the job contributes success to the existing aggregate quality check and unrelated test partitions can run independently

#### Scenario: A required browser case disappears or fails

- **WHEN** a selected case fails, times out, is missing or skipped, or its job is cancelled or skipped
- **THEN** aggregate quality cannot pass even if the remaining checks succeed

### Requirement: Completed roadmaps retain open decisions and verification work

The documentation index SHALL classify the completed extensibility roadmap as historical. Maintained planning references SHALL direct future work to the backlog and just-in-time OpenSpec proposals until another roadmap is selected. Archiving the roadmap SHALL preserve completed session history, open owner checks and outstanding deferrals without treating shipped capabilities as unimplemented.

#### Scenario: Maintainer reviews outstanding work

- **WHEN** the maintainer follows planning references after roadmap archival
- **THEN** EX1–EX8 completion, shipped conditional visibility, genuinely deferred capabilities and the current owner verification list are distinguishable and linked

#### Scenario: RC5 task closure survives the move

- **WHEN** the historical release decision is reviewed
- **THEN** it records the accepted receipt, unknown initial cache state and owner waiver of the RC5 rerun without claiming a new run or changing the release tooling requirement
