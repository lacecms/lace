# create-lace

The Lace project generator. It creates editable Astro site source and typed content configuration without copying CMS engine or admin source into the project.

```bash
pnpm create lace my-site
# Equivalent executable form:
create-lace create my-site
```

To initialize an existing otherwise empty repository, run `create-lace init .` from its root. Only `.git`, `README.md`, and `LICENSE` may already exist. Add `--cloudflare` to either command to include a separate CMS Worker in `worker/`, local `cf:*` scripts, `docs/lace-cloudflare.md` and, with a site, a manual static-site Pages workflow. Generation never deploys or provisions anything.

Choose at most one site mode: `--starter` generates the example Astro site in `site/`; `--existing-site <path>` generates no `site/` and connects an existing Astro project at a relative path outside the target (typically `create-lace cms --existing-site ..` from the site root; the path must reach `astro.config.*` and an `astro` dependency without symbolic links, and the site is never modified); `--no-site` generates the CMS only. Without a flag, an interactive terminal asks for the mode (defaulting to an existing site at `..` when the parent directory is an Astro project); without a terminal the starter is generated. Root scripts, the workspace file, `.env.example`, Compose, Cloudflare files, README, the scenario guides and the operations guide are rendered for the selected mode, and `.lace/manifest.json` records it as `site: { mode, path }`.

The generated root `README.md`, `site/**` files and `lace.config.ts` belong to the project owner. Edit them to define models and design the public site. `init .` preserves any allowed existing README byte-for-byte, records it as user-owned without a digest, and prints the scenario guide paths and `docs/lace-operations.md`; manually incorporate relevant setup text into your existing README if desired. A project generated in `cms/` gets its README and operations guide there. The root workspace files, `.env.example`, Docker Compose, the scenario guides, the operations guide and optional Cloudflare files are managed. `.lace/manifest.json` records the template version, site mode, file ownership, and SHA-256 of each managed file. It contains no credentials and does not hash itself. `lace upgrade` uses these digests to detect local edits and preserves user-owned README/source.

The generated `README.md` is a short index of requirements (Node `>=24.12.0` and pnpm `>=12` minimums, with a link to tested versions), layout and guides. `docs/lace-compose-dev.md` and `docs/lace-compose-production.md` (every mode) and, with `--cloudflare`, `docs/lace-cloudflare.md` give complete ordered journeys; `docs/lace-operations.md` is the reference. The development guide covers install, `pnpm env:prepare`, setup-stage doctor, explicit migration/sync, bootstrap and browser setup at the configured API origin `/admin/`, login, build-token creation, publication and Astro build. Browser setup requires `0.1.0-alpha.2` or later compatible API/admin artifacts. The original `0.1.0-alpha.1` release predates the browser flow; the development and operations guides retain the same short placeholder-only `POST /api/v1/setup/admin` curl alternative, and the operations guide also provides private terminal input to avoid inline credentials in shell history. Tokens expire after one hour, passwords require at least 12 characters, interrupted setup resumes with the same token/email, and completed setup stays closed. Preparation creates a protected `.env` with random local service credentials, leaves the build token empty and refuses to overwrite existing configuration. Other operator scripts load the root `.env`. The site includes user-owned renderers for every built-in block (including the Gallery and Navigation examples, with the Navigation global rendered in the layout header), safe rich text and stable `data-lace-*` selectors, reading one authenticated published export per build. The Compose builder uses an internal API URL for exports and your browser-facing public URL for media, and builds generated `site/` source by default, or the existing site in existing-site mode; no-site projects have no builder.

This generator creates ownership template `0.55.0` with exact `1.2.1` package and image coordinates (`pnpm create lace@1.2.1`, npm channel `latest`). These coordinates become downloadable only after owner publication; repository acceptance uses the exact locally prepared artifacts, and registry availability is not implied. Configuration changes use guarded sync; adding a model or custom block requires site-owned routes and renderers, and incompatible structural changes to populated models need deliberate migration planning. A real Cloudflare account deployment and a real VPS installation remain release-gate work.

Generation stages the project files beside the target. In an existing allowed directory, it adds the staged paths in place and leaves `.git`, `README.md`, and `LICENSE` where they are. If another process occupies a generated path, the command stops and reports the conflict.

If the command reports partial output, compare the paths it lists with the retained staging files. Preserve any later edits, move aside only the listed generated files, and remove generated directories only when empty. Retry once the target contains only the allowed entries, or generate in a separate empty directory. If the process stops before printing paths, look for the sibling `.<target-name>.lace-stage-*` directory and preserve any files whose origin is uncertain. Inspect leftover staging directories before removing them.

For repository development:

```bash
pnpm --filter create-lace test
node packages/create-lace/dist/bin.js create /tmp/my-site
node scripts/generated-project-acceptance.mjs all
```

Cloudflare remote operations use a private `.lace/cloudflare-operator.env` selected with `--operator-env`. The managed `docs/cloudflare-operator.env.example` and operations guide explain single-token versus D1-token-plus-OAuth credentials, read-only preflight and manual alpha.2 migration out of both `.env` and `.env.local`. These commands require a compatible freshly built CLI; published artifacts are immutable.
