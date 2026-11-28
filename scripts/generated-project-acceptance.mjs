import {
  configureListSettings,
  listSettingsMcpProxyJourney,
  verifyListSettingsStarter,
  tlsEdgeProxy,
} from "./journeys/list-settings-mcp-proxy.mjs";
import { backupComposeJourney } from "./journeys/backup-compose.mjs";
import { stableUpgrade } from "./journeys/stable-upgrade.mjs";
import { pinAcceptancePnpm } from "./acceptance-pnpm.mjs";
import { verifyPrebuiltWorkspace } from "./ci-workspace-build.mjs";
import { acquireArtifactLock } from "./release-lock.mjs";
import { persistAcceptance } from "./release-evidence.mjs";
import {
  gifFixtureFrames,
  imageDeliveryJourney,
  verifyImageDelivery,
} from "./journeys/image-delivery.mjs";
import { createRequire } from "node:module";
import { nodeContractsMediaJourney } from "./journeys/node-contracts-media.mjs";
import { consumerSecurityProbes } from "./journeys/consumer-security-probes.mjs";
import { blockOrderJourney, renderedBlockKeys } from "./block-order-acceptance.mjs";
import { builderDiagnosticsJourney } from "./builder-diagnostics-acceptance.mjs";
import { buildSiteJourney } from "./build-site-acceptance.mjs";
import { cloudflareConsumerJourney } from "./cloudflare-consumer-acceptance.mjs";
import { existingSiteJourney } from "./existing-site-acceptance.mjs";
import { importSampleSmoke, validateImportSample } from "./import-smoke.mjs";
import { publicationVisibilityJourney } from "./publication-visibility-acceptance.mjs";
import {
  guideCommands,
  guideDrift,
  reviewEnvironment,
  scenarioGuides,
  updateEnvironment,
} from "./consumer-guides.mjs";
import { nodeBrowserJourney } from "./node-browser-acceptance.mjs";
import { templateUpgradeJourney } from "./template-upgrade-acceptance.mjs";
import { weakEtagJourney } from "./weak-etag-acceptance.mjs";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { buildReferenceSite, referenceSiteExport } from "../tests/fixtures/reference-site.mjs";
import {
  assertBuildThumbnailReads,
  fixtureThumbnail,
  serveBuildThumbnail,
} from "../tests/support/build-thumbnail-fixture.mjs";
import {
  assertSecretFree,
  assertImageFileList,
  checkImageIdentity,
  loadConsumerArtifacts,
  scanFile,
  scanTree,
} from "./consumer-security.mjs";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const timeoutMs = 5 * 60_000;
const secretValues = new Set();
const temporaryPaths = [];
let releaseLock;
let pendingAcceptance;
let composeProject;
let composeCwd;
const capturedDiagnostics = [];
// The generator and package manifests under test: the workspace build by default,
// the extracted inventory archives during exact-artifact (`release`) acceptance.
let generatorBin = join(workspace, "packages/create-lace/dist/bin.js");
let packageRoots = new Map();
const packageRoot = (name) =>
  packageRoots.get(name) ?? join(workspace, "packages", name.slice("@lacecms/".length));
if (process.env.LACE_ACCEPTANCE_SECRET_SENTINEL) {
  secretValues.add(process.env.LACE_ACCEPTANCE_SECRET_SENTINEL);
}

function sanitize(value) {
  let result = String(value);
  for (const secret of secretValues) {
    if (secret.length > 0) result = result.replaceAll(secret, "[REDACTED]");
  }
  return result;
}

async function run(stage, command, args, options = {}) {
  console.info(`Acceptance: ${stage}`);
  if (process.env.LACE_ACCEPTANCE_FAIL_STAGE === stage) {
    throw new Error(`${stage}: injected failure`);
  }
  const child = spawn(command, args, {
    cwd: options.cwd ?? workspace,
    detached: true,
    env: { ...process.env, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let errorOutput = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (errorOutput += chunk));
  const timer = setTimeout(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }, options.timeoutMs ?? timeoutMs);
  const outcome = await new Promise((done) => {
    child.once("error", (error) => done({ error }));
    child.once("exit", (code, signal) => done({ code, signal }));
  });
  clearTimeout(timer);
  if (outcome.error || outcome.code !== 0) {
    throw new Error(
      `${stage}: ${command} failed (${outcome.error?.message ?? outcome.signal ?? outcome.code})\n${sanitize(errorOutput || output).slice(-4000)}`,
    );
  }
  if (!options.intentionalReveal) capturedDiagnostics.push(output, errorOutput);
  return output;
}

async function packageMetadata(directory) {
  return JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
}

async function generatedFiles(root, prefix = "") {
  const files = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await generatedFiles(root, path)));
    else if (entry.isFile()) files.push(path);
    else throw new Error(`snapshot: unsupported generated entry ${path}`);
  }
  return files.sort();
}

async function captureSnapshot(project) {
  const tree = await generatedFiles(project);
  const manifestText = await readFile(join(project, ".lace/manifest.json"), "utf8");
  const manifest = JSON.parse(manifestText);
  const classified = Object.keys(manifest.files).sort();
  if (
    JSON.stringify(
      tree.filter(
        (path) => ![".lace/manifest.json", ".lace/upgrade-instructions.json"].includes(path),
      ),
    ) !== JSON.stringify(classified)
  ) {
    throw new Error("snapshot: unclassified generated files");
  }
  const digests = {};
  const instructions = JSON.parse(
    await readFile(join(project, ".lace/upgrade-instructions.json"), "utf8"),
  );
  if (instructions.templateVersion !== manifest.templateVersion || instructions.schemaVersion !== 1)
    throw new Error("snapshot: invalid upgrade instruction metadata");
  digests[".lace/upgrade-instructions.json"] = createHash("sha256")
    .update(await readFile(join(project, ".lace/upgrade-instructions.json")))
    .digest("hex");
  for (const path of classified) {
    const bytes = await readFile(join(project, path));
    const digest = createHash("sha256").update(bytes).digest("hex");
    digests[path] = digest;
    if (manifest.files[path].owner === "managed" && manifest.files[path].sha256 !== digest) {
      throw new Error(`snapshot: managed hash mismatch for ${path}`);
    }
    if (manifest.files[path].owner === "user" && "sha256" in manifest.files[path]) {
      throw new Error(`snapshot: user-owned hash recorded for ${path}`);
    }
    if (/^(apps|packages|admin|engine)\//u.test(path)) {
      throw new Error(`snapshot: editable engine/admin source at ${path}`);
    }
    if (/LACE_(?:AUTH_SECRET|BUILD_TOKEN|MINIO_ROOT_SECRET)=\S/u.test(bytes.toString("utf8"))) {
      throw new Error(`snapshot: credential in ${path}`);
    }
  }
  return { tree, manifest: manifestText, digests };
}

/** A minimal standalone Astro parent for existing-site snapshot variants. */
async function writeAstroParent(root) {
  await writeFile(join(root, "astro.config.mjs"), "export default {};\n");
  await writeFile(
    join(root, "package.json"),
    `${JSON.stringify({ name: "existing-site", private: true, dependencies: { astro: "7.3.3" } })}\n`,
  );
}

const snapshotVariants = [
  ["default", []],
  ["cloudflare", ["--cloudflare"]],
  ["existing", ["--existing-site", ".."]],
  ["existing-cloudflare", ["--existing-site", "..", "--cloudflare"]],
  ["none", ["--no-site"]],
  ["none-cloudflare", ["--no-site", "--cloudflare"]],
];

async function verifySnapshots(parent, update = false) {
  for (const [variant, flags] of snapshotVariants) {
    const existing = flags.includes("--existing-site");
    const roots = [join(parent, `${variant}-a`), join(parent, `${variant}-b`)];
    for (const root of roots) {
      await mkdir(root, { recursive: true });
      if (existing) await writeAstroParent(root);
      await run(`snapshot-${variant}`, "node", [
        generatorBin,
        "create",
        join(root, "acceptance-site"),
        ...(flags.length === 0 ? ["--starter"] : flags),
      ]);
    }
    const first = await captureSnapshot(join(roots[0], "acceptance-site"));
    const second = await captureSnapshot(join(roots[1], "acceptance-site"));
    if (JSON.stringify(first) !== JSON.stringify(second)) {
      throw new Error(`snapshot: ${variant} generation is not byte-stable`);
    }
    const cloudflare = flags.includes("--cloudflare");
    if (
      cloudflare !== first.tree.includes("worker/wrangler.jsonc") ||
      first.tree.includes("wrangler.jsonc")
    ) {
      throw new Error(`snapshot: ${variant} Cloudflare files do not match the selected options`);
    }
    const site = JSON.parse(first.manifest).site;
    const expectedMode = existing ? "existing" : flags.includes("--no-site") ? "none" : "starter";
    if (
      site?.mode !== expectedMode ||
      first.tree.some((path) => path.startsWith("site/")) !== (expectedMode === "starter")
    ) {
      throw new Error(`snapshot: ${variant} site mode or site/ files do not match`);
    }
    const path = join(workspace, "tests", "fixtures", "generated-project", `${variant}.json`);
    const actual = `${JSON.stringify(first, null, 2)}\n`;
    if (update) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, actual);
    } else if ((await readFile(path, "utf8")) !== actual) {
      throw new Error(
        `snapshot: ${variant} fixture differs; inspect generated tree before updating`,
      );
    }
  }
  console.info(
    `Generated ${snapshotVariants.map(([variant]) => variant).join(", ")} snapshots match two byte-stable regenerations`,
  );
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (typeof address === "string" || address === null) throw new Error("port: no TCP address");
  await new Promise((resolve) => server.close(resolve));
  return address.port;
}

async function prepareCompose(project, parent, releaseArtifacts) {
  composeCwd = project;
  composeProject = `lace23c${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const apiPort = await freePort();
  const httpPort = await freePort();
  const apiImage =
    releaseArtifacts?.images.api.imageId ??
    process.env.LACE_ACCEPTANCE_API_IMAGE ??
    `${composeProject}-api:local`;
  const builderImage =
    releaseArtifacts?.images.builder.imageId ??
    process.env.LACE_ACCEPTANCE_BUILDER_IMAGE ??
    `${composeProject}-builder:local`;
  if (!releaseArtifacts && !process.env.LACE_ACCEPTANCE_API_IMAGE) {
    await run("image-api", "docker", ["build", "-f", "apps/api/Dockerfile", "-t", apiImage, "."], {
      timeoutMs: 20 * 60_000,
    });
  }
  if (!releaseArtifacts && !process.env.LACE_ACCEPTANCE_BUILDER_IMAGE) {
    await run(
      "image-builder",
      "docker",
      ["build", "-f", "apps/builder/Dockerfile", "-t", builderImage, "."],
      { timeoutMs: 20 * 60_000 },
    );
  }
  return {
    apiPort,
    httpPort,
    images: { api: apiImage, builder: builderImage },
    parent,
    project,
    releaseArtifacts,
    values: {},
  };
}

async function compose(stage, args, options = {}) {
  if (!composeProject || !composeCwd) throw new Error("Compose is not prepared");
  return run(stage, "docker", ["compose", "--project-name", composeProject, ...args], {
    cwd: composeCwd,
    ...options,
  });
}

async function verifyPrivateBucket(stage) {
  await compose(stage, [
    "exec",
    "-T",
    "api",
    "node",
    "-e",
    [
      "const { LACE_MINIO_ENDPOINT: endpoint, LACE_MINIO_BUCKET: bucket } = process.env;",
      "fetch(new URL(bucket, endpoint), { signal: AbortSignal.timeout(5000) })",
      ".then(r => { if (r.status !== 403) throw Error('Expected a private bucket (403)'); })",
      ".catch(e => { console.error(e.message); process.exitCode = 1; });",
    ].join(" "),
  ]);
}

/** Follows every build-export page and returns the strictly validated assembled export. */
async function readExport(base, token) {
  const { readCompleteBuildExport } = await import("../packages/test-utils/dist/index.js");
  const complete = await readCompleteBuildExport(
    (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }),
    new URL("/", base).toString(),
    token,
  );
  return complete.export;
}

async function request(base, path, options = {}) {
  const response = await fetch(new URL(path, base), {
    ...options,
    headers: {
      ...(options.json === undefined ? {} : { "content-type": "application/json" }),
      ...options.headers,
    },
    ...(options.json === undefined ? {} : { body: JSON.stringify(options.json) }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(`HTTP ${path}: status ${response.status}; ${sanitize(JSON.stringify(body))}`);
  }
  return { body, response };
}

/** The reviewed development-guide setup sequence; the guide must document exactly these commands. */
export const developmentNodeSetup = scenarioGuides.development.sequence;

/**
 * Requires a consumer's generated scenario guide to document exactly the
 * reviewed command sequence the journeys run (`development`, `production` or
 * `cloudflare`), each naming an existing package script; drift fails naming the guide.
 */
const guideContractStages = Object.freeze({
  development: "development-guide-contract",
  production: "production-guide-contract",
  cloudflare: "cloudflare-guide-contract",
});

async function guideContract(project, name) {
  const stage = guideContractStages[name];
  console.info(`Acceptance: ${stage}`);
  const guide = scenarioGuides[name];
  const commands = guideCommands(await readFile(join(project, guide.path), "utf8"), guide);
  const drift = guideDrift(guide, commands, (await packageMetadata(project)).scripts);
  if (drift !== null) throw new Error(`${stage}: ${drift}`);
}

/** Runs one documented command whose exit status is part of the check. */
function runStatus(stage, command, args, options = {}) {
  console.info(`Acceptance: ${stage}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? workspace,
    encoding: "utf8",
    env: { ...process.env, ...options.env },
    timeout: timeoutMs,
  });
  capturedDiagnostics.push(result.stdout ?? "", result.stderr ?? "");
  return result;
}

async function waitApiReady(base) {
  console.info("Acceptance: api-ready");
  let last = "no response";
  for (const deadline = Date.now() + 5 * 60_000; Date.now() < deadline;) {
    try {
      const response = await fetch(new URL("health/ready", base), {
        signal: AbortSignal.timeout(2_000),
      });
      const body = await response.json().catch(() => undefined);
      if (response.ok && body?.status === "ready") return;
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`api-ready: API did not become ready (${sanitize(last)})`);
}

/**
 * Follows the generated Compose development guide: packed install (substituting `pnpm install`),
 * environment preparation and review, setup doctor, migration without a
 * pre-created directory, sync, bootstrap and `pnpm dev:api`; then browser setup,
 * tour and media, and publication through the API.
 */
async function nodeJourney(context) {
  context.listSettingsConfiguration = await configureListSettings(context.project);
  const { project, apiPort } = context;
  const base = `http://127.0.0.1:${apiPort}/`;
  await guideContract(project, "development");

  const prepared = JSON.parse(
    (await run("env-prepare", "pnpm", ["env:prepare", "--json"], { cwd: project }))
      .trim()
      .split("\n")
      .at(-1),
  );
  if (prepared.ok !== true || prepared.code !== "ENV_PREPARED")
    throw new Error("env-prepare: unexpected preparation result");
  const envPath = join(project, ".env");
  // The development guide's review step: images, ports and both origins; credentials stay generated.
  const reviewed = reviewEnvironment(await readFile(envPath, "utf8"), {
    LACE_API_IMAGE: context.images.api,
    LACE_BUILDER_IMAGE: context.images.builder,
    LACE_API_PORT: String(apiPort),
    LACE_HTTP_PORT: String(context.httpPort),
    LACE_PUBLIC_BASE_URL: base,
    LACE_API_BASE_URL: base,
  });
  await writeFile(envPath, reviewed);
  context.values = parseEnv(reviewed);
  for (const key of [
    "LACE_AUTH_SECRET",
    "LACE_MINIO_ROOT_ACCESS_KEY",
    "LACE_MINIO_ROOT_SECRET",
    "LACE_BUILDER_SECRET",
  ]) {
    if (!context.values[key]) throw new Error(`env-prepare: ${key} was not generated`);
    secretValues.add(context.values[key]);
  }
  await compose("image-storage", ["pull", "--policy", "missing", "minio"]);

  const doctor = runStatus(
    "doctor-setup",
    "pnpm",
    [...developmentNodeSetup[2].split(" ").slice(1), "--json"],
    {
      cwd: project,
    },
  );
  let report;
  try {
    report = JSON.parse(doctor.stdout);
  } catch {
    throw new Error(
      `doctor-setup: invalid JSON\n${sanitize(doctor.stdout + doctor.stderr).slice(-2000)}`,
    );
  }
  const checks = Object.fromEntries(report.data.checks.map((check) => [check.id, check.status]));
  if (
    doctor.status !== 0 ||
    checks.migrations !== "expected" ||
    checks["api-readiness"] !== "expected"
  )
    throw new Error(`doctor-setup: unexpected setup report ${sanitize(JSON.stringify(checks))}`);

  const dataDirectory = join(project, ".lace", "data");
  if (await stat(dataDirectory).catch(() => undefined))
    throw new Error("cli-db-migrate: database parent was created before fresh migration");
  for (const script of ["db:migrate", "content:sync"]) {
    const output = await run(`cli-${script.replace(":", "-")}`, "pnpm", [script, "--json"], {
      cwd: project,
    });
    if (!JSON.parse(output).ok) throw new Error(`cli-${script}: unsuccessful result`);
    if (script === "db:migrate" && !(await stat(dataDirectory)).isDirectory())
      throw new Error("cli-db-migrate: migration did not create the database parent");
  }
  const bootstrap = JSON.parse(
    await run("cli-bootstrap", "pnpm", ["auth:bootstrap", "--json"], {
      cwd: project,
      intentionalReveal: true,
    }),
  );
  const token = bootstrap.data?.token;
  if (!bootstrap.ok || typeof token !== "string") throw new Error("cli-bootstrap: missing token");
  secretValues.add(token);
  await compose("compose-config", ["config", "--quiet"]);
  await run("dev-api", "pnpm", ["dev:api"], {
    cwd: project,
    env: { COMPOSE_PROJECT_NAME: composeProject },
    timeoutMs: 10 * 60_000,
  });
  await waitApiReady(base);
  await verifyPrivateBucket("development-private-storage");

  const email = "acceptance@lace.test";
  const password = randomBytes(24).toString("hex");
  secretValues.add(password);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgZGIGAAAOAAeCcsnOAAAAAElFTkSuQmCC",
    "base64",
  );
  await nodeBrowserJourney({
    base,
    diagnostics: capturedDiagnostics,
    email,
    password,
    png,
    secretValues,
    token,
    workspace,
  });
  // A refused operator command names the operation, the cause and the next action.
  // As the generated guide instructs, host database commands run while the Compose
  // API is stopped: host access to its live SQLite file through a VM file share
  // leaves container processes with diverging views.
  await compose("stop-api-for-host-command", ["stop", "api", "dispatcher"]);
  const refusedBootstrap = runStatus(
    "cli-bootstrap-refused",
    "pnpm",
    ["auth:bootstrap", "--json"],
    {
      cwd: project,
    },
  );
  const refusal = JSON.parse(refusedBootstrap.stdout.trim().split("\n").at(-1) ?? "{}");
  if (
    refusedBootstrap.status !== 6 ||
    refusal.ok !== false ||
    refusal.code !== "OPERATION_FAILED" ||
    refusal.operation !== "auth bootstrap" ||
    !/already completed/u.test(refusal.reason ?? "") ||
    (refusal.nextAction ?? "").length < 20 ||
    "token" in (refusal.data ?? {})
  )
    throw new Error(
      `cli-bootstrap-refused: unexpected completed-setup refusal ${sanitize(refusedBootstrap.stdout).slice(-1000)}`,
    );
  await run("dev-api-restart", "pnpm", ["dev:api"], {
    cwd: project,
    env: { COMPOSE_PROJECT_NAME: composeProject },
    timeoutMs: 10 * 60_000,
  });
  await waitApiReady(base);
  const login = await request(base, "/api/auth/sign-in/email", {
    method: "POST",
    headers: { origin: base.slice(0, -1) },
    json: { email, password },
  });
  const cookie = login.response.headers.getSetCookie()[0]?.split(";")[0];
  if (!cookie) throw new Error("login: no session cookie");
  secretValues.add(cookie);
  const models = await request(base, "/api/v1/admin/content-models", {
    headers: { cookie },
  });
  const modelNames = models.body?.items?.map((item) => item.key);
  if (JSON.stringify(modelNames) !== JSON.stringify(["home", "posts", "settings", "navigation"])) {
    throw new Error(`api: generated config mismatch: ${JSON.stringify(modelNames)}`);
  }
  const homeEntries = await request(base, "/api/v1/admin/models/home/entries", {
    headers: { cookie },
  });
  const homeId = homeEntries.body?.items?.[0]?.id;
  if (typeof homeId !== "string") throw new Error("home: synchronized draft missing");
  // The image uploaded through Media in the browser.
  const library = await request(base, "/api/v1/admin/media", { headers: { cookie } });
  const mediaId = library.body?.items?.find((item) => item.filename === "onboarding.png")?.id;
  if (typeof mediaId !== "string") throw new Error("media: browser upload missing from library");
  // Describe the uploaded image once in Media; the hero inherits its alt text.
  const mediaDetail = await request(base, `/api/v1/admin/media/${mediaId}`, {
    headers: { cookie },
  });
  const described = await request(base, `/api/v1/admin/media/${mediaId}`, {
    method: "PATCH",
    headers: { cookie, "if-match": mediaDetail.response.headers.get("etag") ?? "" },
    json: { alt: acceptanceMediaAlt, focalPoint: { x: 0.25, y: 0.75 } },
  });
  if (described.response.status !== 200 || described.body?.media?.alt !== acceptanceMediaAlt)
    throw new Error(`media: metadata update failed with ${described.response.status}`);
  // Blocks are saved at the versions the API reports for the posts model.
  const blockVersions = new Map(
    (models.body.items.find((item) => item.key === "posts")?.blockDefinitions ?? []).map(
      (definition) => [definition.type, definition.version],
    ),
  );
  const richText = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Published rich text" }] }],
  };
  // The hero carries an anchor and an editor class; a hidden quote is stored and
  // published but must never reach the built site.
  const blocks = [
    {
      type: "hero",
      anchor: "intro",
      className: "hero--wide",
      data: { heading: "Published hero", image: mediaId },
    },
    { type: "richText", data: { content: richText } },
    {
      type: "image",
      data: { media: mediaId, alt: "Onboarding image", caption: "Published caption" },
      settings: { lightbox: true },
    },
    { type: "quote", data: { quote: "Published quote", attribution: "Lace" } },
    {
      type: "cta",
      data: { heading: "Published call to action", actionLabel: "Home", actionUrl: "/" },
    },
    { type: "gallery", data: { title: "Published gallery", images: [{ media: mediaId }] } },
    {
      type: "navigation",
      data: { name: "Published navigation", links: [{ label: "Home", url: "/" }] },
    },
    { type: "quote", hidden: true, data: { quote: "Hidden acceptance quote" } },
  ].map((block, index) => {
    const schemaVersion = blockVersions.get(block.type);
    if (schemaVersion === undefined) throw new Error(`edit: posts does not allow ${block.type}`);
    return {
      ...block,
      key: `01J${String(index).padStart(23, "0")}`,
      schemaVersion,
      position: (index + 1) * 1024,
    };
  });
  await request(base, `/api/v1/admin/entries/${homeId}/publish`, {
    method: "POST",
    headers: { cookie },
    json: { expectedRevision: 1 },
  });
  const created = await request(base, "/api/v1/admin/models/posts/entries", {
    method: "POST",
    headers: { cookie },
    json: {
      blocks: [],
      fields: { summary: "Acceptance summary" },
      slug: "acceptance",
      title: "Draft title",
    },
  });
  const entryId = created.body?.id;
  if (typeof entryId !== "string") throw new Error("edit: entry ID missing");
  const saved = await request(base, `/api/v1/admin/entries/${entryId}/draft`, {
    method: "PUT",
    headers: { cookie },
    json: {
      blocks,
      expectedRevision: 1,
      fields: { summary: "Acceptance summary" },
      slug: "acceptance",
      title: "Published acceptance title",
    },
  });
  const revision = saved.body?.draft?.revision;
  if (revision !== 2) throw new Error("edit: unexpected revision");
  await request(base, `/api/v1/admin/entries/${entryId}/publish`, {
    method: "POST",
    headers: { cookie },
    json: { expectedRevision: revision },
  });
  const createdToken = await request(base, "/api/v1/admin/api-tokens", {
    method: "POST",
    headers: { cookie },
    json: { name: "acceptance-builder" },
  });
  const buildToken = createdToken.body?.token;
  if (typeof buildToken !== "string") throw new Error("build: token missing");
  secretValues.add(buildToken);
  // Development guide: put the one-time build token value into LACE_BUILD_TOKEN in .env.
  context.values.LACE_BUILD_TOKEN = buildToken;
  await writeEnvironment(context);
  await run("astro-build", "pnpm", ["build"], {
    cwd: project,
    env: {
      LACE_API_BASE_URL: base,
      LACE_PUBLIC_BASE_URL: base,
      LACE_BUILD_TOKEN: buildToken,
      ASTRO_TELEMETRY_DISABLED: "1",
    },
  });
  await run("astro-typecheck", "pnpm", ["typecheck"], { cwd: project });
  const html = await readFile(
    join(project, "site", "dist", "blog", "acceptance", "index.html"),
    "utf8",
  );
  if (!html.includes("Published acceptance title")) {
    throw new Error("astro-build: published content missing from generated site");
  }
  await verifyRenderedMedia(html, base, png);
  for (const type of ["hero", "richText", "image", "quote", "cta", "gallery", "navigation"]) {
    if (!html.includes(`data-lace-block="${type}"`))
      throw new Error(`astro-build: missing ${type}`);
  }
  if (!/<section class="hero hero--wide" [^>]*\bid="intro"/u.test(html))
    throw new Error("astro-build: hero anchor or editor class missing");
  const hiddenKey = blocks.find((block) => block.hidden === true)?.key ?? "";
  if (html.includes("Hidden acceptance quote") || html.includes(hiddenKey))
    throw new Error("astro-build: hidden block rendered");
  if (html.includes(buildToken)) throw new Error("astro-build: exposed build token");
  await importSampleSmoke({
    stage: "node-import",
    project,
    base,
    cookie,
    run,
    readExport,
    secretValues,
    workspace,
  });
  console.info(
    "Generated Node journey from the development guide: env prepare, setup doctor, migrate without mkdir, sync, bootstrap, dev:api, browser setup, tour, media, publish with block envelopes, Astro build and sample import passed",
  );
  return { base, cookie, png, entryId, mediaId, blocks, buildToken, token, password, email };
}

const acceptanceMediaAlt = "Onboarding media alt";

/** Reads one attribute of a rendered tag; `null` when absent. */
function attribute(tag, name) {
  const match = new RegExp(`\\s${name}(?:="([^"]*)")?(?=[\\s>])`, "u").exec(tag);
  return match === null ? null : (match[1] ?? "");
}

async function verifyRenderedMedia(html, base, bytes) {
  const images = [...html.matchAll(/<img\b[^>]*data-lace-part="media"[^>]*>/gu)].map(
    ([tag]) => tag,
  );
  if (images.length < 2) throw new Error("media: generated hero/image links missing");
  for (const tag of images) {
    // Block images are WebP variants the build made from the API's original.
    if (!/^\/_astro\/\S+\.webp 1w$/u.test(attribute(tag, "srcset") ?? ""))
      throw new Error("media: rendered image has no build variant");
    // The uploaded PNG is 1×1 and was given a focal point at 25 % / 75 %.
    if (attribute(tag, "width") !== "1" || attribute(tag, "height") !== "1")
      throw new Error("media: rendered image dimensions are missing");
    if (!(attribute(tag, "style") ?? "").startsWith("object-position:25% 75%"))
      throw new Error("media: rendered image lacks the focal-point object position");
  }
  // The image block's lightbox opens the original on the browser-facing origin.
  const originals = [...html.matchAll(/<img\b[^>]*data-lace-part="lightbox-media"[^>]*>/gu)];
  if (originals.length !== 1) throw new Error("media: lightbox original missing");
  for (const [tag] of originals) {
    const url = attribute(tag, "src") ?? "";
    if (!url.startsWith(`${base}api/v1/public/media/`))
      throw new Error("media: URL is not browser-facing");
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok || !Buffer.from(await response.arrayBuffer()).equals(bytes))
      throw new Error("media: browser URL did not return uploaded image");
  }
  const alts = images.map((tag) => attribute(tag, "alt"));
  // The hero inherits the media alt text; the image block keeps its own.
  if (!alts.includes(acceptanceMediaAlt) || !alts.includes("Onboarding image"))
    throw new Error(
      `media: rendered alt text is not the effective alt text: ${JSON.stringify(alts)}`,
    );
}

async function productionSmoke(context, session) {
  await guideContract(context.project, "production");
  const publicBase = `http://127.0.0.1:${context.httpPort}/`;
  context.values.LACE_PUBLIC_BASE_URL = publicBase;
  context.values.LACE_API_BASE_URL = publicBase;
  await writeEnvironment(context);
  // The production guide's "Start the full stack" command, under this run's Compose project.
  await run("compose-production", "pnpm", ["prod:start"], {
    cwd: context.project,
    env: { COMPOSE_PROJECT_NAME: composeProject },
    timeoutMs: 10 * 60_000,
  });
  await compose("compose-production-ps", ["ps"]);
  await waitHealthy(publicBase, "compose-production");
  await verifyPrivateBucket("production-private-storage");
  const running = JSON.parse(
    await compose("production-api-ports", ["ps", "--format", "json", "api"], {
      intentionalReveal: true,
    }),
  );
  if (running.Publishers?.some((port) => port.PublishedPort))
    throw new Error("compose-production: API still publishes a host port");
  try {
    await fetch(`http://127.0.0.1:${context.apiPort}/health/ready`, {
      signal: AbortSignal.timeout(2000),
    });
    throw new Error("compose-production: old API endpoint still responds");
  } catch (error) {
    if (error.message === "compose-production: old API endpoint still responds") throw error;
  }
  const login = await request(publicBase, "/api/auth/sign-in/email", {
    method: "POST",
    headers: { origin: publicBase.slice(0, -1) },
    json: { email: session.email, password: session.password },
  });
  const cookie = login.response.headers.getSetCookie()[0]?.split(";")[0];
  if (!cookie) throw new Error("compose-production: sign-in returned no session");
  secretValues.add(cookie);
  session.base = publicBase;
  session.cookie = cookie;
  await readExport(publicBase, session.buildToken);
  const admin = await fetch(new URL("/admin/", publicBase), {
    signal: AbortSignal.timeout(20_000),
  });
  if (!admin.ok) {
    throw new Error(
      `compose-production: admin returned ${admin.status}: ${sanitize((await admin.text()).slice(0, 500))}`,
    );
  }
  let built = false;
  let lastBuildState = "no build recorded";
  for (let attempt = 0; attempt < 720; attempt += 1) {
    let html;
    try {
      const response = await fetch(new URL("/blog/acceptance/", publicBase), {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        html = await response.text();
      }
    } catch {
      /* Wait for the fixed-command builder to publish its release. */
    }
    if (html?.includes("Published acceptance title")) {
      await verifyRenderedMedia(html, session.base, session.png);
      built = true;
      break;
    }
    if (attempt % 30 === 0) {
      let failedState;
      try {
        const history = await request(session.base, "/api/v1/admin/site-builds", {
          headers: { cookie: session.cookie },
        });
        const latest = history.body?.items?.[0];
        if (latest) {
          const state = `${latest.status}${latest.error ? `: ${latest.error}` : ""}`;
          if (state !== lastBuildState) {
            lastBuildState = state;
            console.info(`Production build state: ${sanitize(state)}`);
          }
          if (latest.status === "failed") {
            failedState = state;
          }
        }
      } catch (error) {
        // A transient history read does not stop the release wait; keep it for diagnosis.
        lastBuildState = `history unavailable: ${error instanceof Error ? error.message : error}`;
      }
      if (failedState)
        throw new Error(`compose-production: builder failed (${sanitize(failedState)})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!built) {
    throw new Error(
      `compose-production: builder did not publish generated site (${lastBuildState})`,
    );
  }
  console.info("Generated Compose production services and web proxy passed");
}

/** Waits for the web proxy's readiness after a detached Compose start. */
async function waitHealthy(publicBase, stage) {
  const deadline = Date.now() + 5 * 60_000;
  let last = "no response";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(new URL("/health/ready", publicBase), {
        signal: AbortSignal.timeout(2000),
      });
      const body = await response.json().catch(() => undefined);
      if (response.ok && body?.status === "ready") return;
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${stage}: web proxy is not ready (${sanitize(last)})`);
}

/** Previews a generated `--cloudflare` project's static output built against the Node API. */
async function cloudflarePagesSmoke(context, tarballs) {
  const cloudProject = join(context.parent, "cloudflare-pages", "acceptance-site");
  await mkdir(dirname(cloudProject), { recursive: true });
  await run("cloudflare-generate", "node", [generatorBin, "create", cloudProject, "--cloudflare"]);
  await installPackedConsumer(cloudProject, tarballs);
  await run("cloudflare-bundle", "pnpm", ["build"], {
    cwd: cloudProject,
    env: {
      ASTRO_TELEMETRY_DISABLED: "1",
      LACE_API_BASE_URL: `http://127.0.0.1:${context.httpPort}/`,
      LACE_PUBLIC_BASE_URL: `http://127.0.0.1:${context.httpPort}/`,
      LACE_BUILD_TOKEN: context.values.LACE_BUILD_TOKEN,
    },
  });
  const workflow = await readFile(
    join(cloudProject, ".github", "workflows", "cloudflare.yml"),
    "utf8",
  );
  if (!workflow.includes("wrangler pages deploy site/dist")) {
    throw new Error("cloudflare-bundle: generated Pages paths differ");
  }
  const port = await freePort();
  const child = spawn(
    "pnpm",
    [
      "exec",
      "wrangler",
      "pages",
      "dev",
      "site/dist",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--show-interactive-dev-session",
      "false",
    ],
    {
      cwd: cloudProject,
      detached: true,
      env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (output += chunk));
  try {
    let served = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (child.exitCode !== null) break;
      try {
        const response = await fetch(`http://127.0.0.1:${port}/blog/acceptance/`, {
          signal: AbortSignal.timeout(1000),
        });
        if (response.ok && (await response.text()).includes("Published acceptance title")) {
          served = true;
          break;
        }
      } catch {
        /* Wait for local Pages runtime. */
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!served)
      throw new Error(`cloudflare-pages: local preview failed\n${sanitize(output).slice(-2500)}`);
  } finally {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
  console.info("Generated Cloudflare Pages bundle preview passed");
}

function cloudflareOperations(tarballs) {
  return {
    capturedDiagnostics,
    freePort,
    generator: generatorBin,
    guideContract,
    installPackedConsumer: (project) => installPackedConsumer(project, tarballs),
    run,
    sanitize,
    secretValues,
    workspace,
  };
}

async function packConsumerGraph(tarballDirectory) {
  const root = await packageMetadata(join(workspace, "packages/create-lace/templates"));
  const site = await packageMetadata(join(workspace, "packages/create-lace/templates/site"));
  const pending = Object.keys({ ...root.dependencies, ...site.dependencies }).filter((name) =>
    name.startsWith("@lacecms/"),
  );
  const packages = new Map();
  while (pending.length > 0) {
    const name = pending.pop();
    if (packages.has(name)) continue;
    const directory = join(workspace, "packages", name.slice("@lacecms/".length));
    const manifest = await packageMetadata(directory);
    if (manifest.name !== name) throw new Error(`pack: missing workspace package ${name}`);
    packages.set(name, directory);
    pending.push(
      ...Object.keys(manifest.dependencies ?? {}).filter((dependency) =>
        dependency.startsWith("@lacecms/"),
      ),
    );
  }
  const tarballs = new Map();
  for (const [name, directory] of [...packages].sort(([a], [b]) => a.localeCompare(b))) {
    const packed = JSON.parse(
      await run("pack", "pnpm", ["pack", "--pack-destination", tarballDirectory, "--json"], {
        cwd: directory,
      }),
    );
    const filename = packed.filename;
    if (!filename) throw new Error(`pack: no tarball reported for ${name}`);
    tarballs.set(name, filename);
  }
  return tarballs;
}

async function installPackedConsumer(
  project,
  tarballs,
  artifactPath = ".lace/acceptance-packages",
) {
  const artifactDirectory = join(project, artifactPath);
  await mkdir(artifactDirectory, { recursive: true });
  const references = new Map();
  for (const [name, filename] of tarballs) {
    await copyFile(filename, join(artifactDirectory, basename(filename)));
    references.set(name, `file:${artifactPath}/${basename(filename)}`);
  }
  // Existing-site and no-site projects have no site/ workspace package.
  const hasSite = await stat(join(project, "site/package.json")).then(
    () => true,
    () => false,
  );
  for (const directory of hasSite ? [project, join(project, "site")] : [project]) {
    const path = join(directory, "package.json");
    const packageJson = await packageMetadata(directory);
    for (const section of ["dependencies", "devDependencies"]) {
      for (const name of Object.keys(packageJson[section] ?? {})) {
        if (references.has(name)) {
          const reference = references.get(name);
          packageJson[section][name] =
            directory === project ? reference : reference.replace("file:", "file:../");
        }
      }
    }
    await writeFile(path, `${JSON.stringify(packageJson, null, 2)}\n`);
  }
  const workspaceFile = join(project, "pnpm-workspace.yaml");
  const workspaceYaml = await readFile(workspaceFile, "utf8");
  // A global file: override of a package the site importer also declares makes
  // pnpm's frozen check compare root- and site-relative paths, so those packages
  // are overridden only where another Lace package depends on them.
  const siteDirect = new Set(
    hasSite ? Object.keys((await packageMetadata(join(project, "site"))).dependencies ?? {}) : [],
  );
  const scoped = [];
  for (const parent of references.keys()) {
    const manifest = await packageMetadata(packageRoot(parent));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      if (siteDirect.has(dependency) && references.has(dependency))
        scoped.push([`${parent}>${dependency}`, references.get(dependency)]);
    }
  }
  const overrides = [
    ...[...references].filter(([name]) => !siteDirect.has(name)),
    ...scoped.sort(([left], [right]) => left.localeCompare(right)),
  ]
    .map(([name, file]) => `  '${name}': '${file}'`)
    .join("\n");
  // pnpm verifies the workspace lockfile before resolving the packed consumer.
  // Carry its approved release-age exceptions into the disposable project.
  const minimumReleaseAgeExclude = JSON.parse(
    await run("install-release-age-exclusions", "pnpm", [
      "config",
      "get",
      "minimumReleaseAgeExclude",
      "--location=project",
      "--json",
    ]),
  );
  const releaseAgePolicy = minimumReleaseAgeExclude?.length
    ? `\nminimumReleaseAgeExclude: ${JSON.stringify(minimumReleaseAgeExclude)}\n`
    : "";
  await writeFile(workspaceFile, `${workspaceYaml}\noverrides:\n${overrides}\n${releaseAgePolicy}`);
  await copyFile(join(workspace, "pnpm-lock.yaml"), join(project, "pnpm-lock.yaml"));
  await run("install", "pnpm", ["install", "--no-frozen-lockfile"], {
    cwd: project,
  });
  await run("frozen-install", "pnpm", ["install", "--frozen-lockfile"], {
    cwd: project,
  });
  const lock = await readFile(join(project, "pnpm-lock.yaml"), "utf8");
  if (/workspace:|link:\.\.\//u.test(lock) || lock.includes(workspace)) {
    throw new Error("install: lockfile resolves to the Lace source workspace");
  }
  const projectReal = await realpath(project);
  for (const name of tarballs.keys()) {
    const installPath = join(project, "node_modules", ...name.split("/"));
    const resolved = await realpath(installPath).catch(() => undefined);
    if (resolved && !resolved.startsWith(`${projectReal}/`)) {
      throw new Error(`install: ${name} resolves outside generated project: ${resolved}`);
    }
  }
}

/** Builds the packed starter against a local export server, without Docker. */
async function starterJourney(project) {
  const exported = JSON.parse(
    await readFile(join(workspace, "apps/site/src/fixtures/published-export.json"), "utf8"),
  );
  const videos = exported.entries
    .find((entry) => entry.path === "/about")
    .blocks.filter((block) => block.type === "videoEmbed");
  exported.entries = exported.entries.slice(0, 2);
  exported.entries[1].blocks.push(...videos);
  // The fixture navigation global has a submenu; the post holds a gallery.
  const navigation = exported.globals.find((global) => global.modelKey === "navigation");
  exported.globals = [
    navigation,
    {
      blocks: [],
      internalLinks: [],
      fields: {
        description: "Acceptance site description",
        image: "hero-media",
        siteName: "Acceptance Studio",
        tagline: "Built from the packed starter",
      },
      id: "settings-entry",
      modelKey: "settings",
      publishedAt: "2026-09-20T00:00:00.000Z",
    },
  ];
  // The starter's SEO mappings: posts fall back to `summary`, settings holds the defaults.
  exported.seo = {
    defaults: {
      description: "description",
      image: "image",
      modelKey: "settings",
      siteName: "siteName",
      titleTemplate: null,
    },
    models: {
      home: { description: null, image: null },
      posts: { description: "summary", image: null },
    },
  };
  const siteUrl = "https://starter.example/";
  const token = `lace_build_${randomBytes(16).toString("hex")}`;
  secretValues.add(token);
  // One opaque 1×1 PNG stands in for every fixture original.
  const starterPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgZGIGAAAOAAeCcsnOAAAAAElFTkSuQmCC",
    "base64",
  );
  const starterMedia = new Map(Object.keys(exported.media).map((id) => [id, starterPng]));
  const sharp = createRequire(join(project, "site/package.json"))("sharp");
  const starterThumbnail = await fixtureThumbnail(sharp, starterPng);
  const thumbnails = new Map([
    ["hero-media", starterThumbnail],
    ["post-media", starterThumbnail],
  ]);
  const imageRequests = new Map();
  const starterPort = await freePort();
  const pages = ["site/dist/index.html", "site/dist/blog/first-post/index.html"];
  const build = async (label, body, siteEnvironment) => {
    let requests = 0;
    const evidence = { thumbnails: [], originals: [] };
    imageRequests.set(label, evidence);
    const server = createHttpServer((request, response) => {
      // The build fetches media originals for image variants.
      const media = /^\/api\/v1\/public\/media\/([\w-]+)$/u.exec(request.url ?? "");
      if (media !== null && starterMedia.has(media[1])) {
        if (request.headers.authorization !== undefined) {
          response.writeHead(400).end();
          return;
        }
        evidence.originals.push(media[1]);
        response.writeHead(200, {
          "content-type": body.media[media[1]].mimeType,
          "cache-control": "public, max-age=86400",
        });
        response.end(starterMedia.get(media[1]));
        return;
      }
      if (
        serveBuildThumbnail(request, response, { token, thumbnails, requests: evidence.thumbnails })
      )
        return;
      requests++;
      if (
        request.url !== "/api/v1/public/build-export" ||
        request.headers.authorization !== `Bearer ${token}`
      ) {
        response.writeHead(403, { "content-type": "application/json" });
        response.end(
          JSON.stringify({ error: { code: "AUTHORIZATION_DENIED", message: "Denied" } }),
        );
        return;
      }
      response.writeHead(200, { "content-type": "application/json", etag: '"7"' });
      response.end(JSON.stringify(body));
    });
    await new Promise((done, fail) => {
      server.once("error", fail);
      server.listen(starterPort, "127.0.0.1", done);
    });
    try {
      await run(label, "pnpm", ["build"], {
        cwd: project,
        env: {
          ASTRO_TELEMETRY_DISABLED: "1",
          LACE_API_BASE_URL: `http://127.0.0.1:${server.address().port}/`,
          LACE_BUILD_TOKEN: token,
          LACE_PUBLIC_BASE_URL: "https://public.example/lace/",
          LACE_SITE_INDEXING: "",
          ...siteEnvironment,
        },
      });
    } finally {
      await new Promise((done) => server.close(done));
    }
    if (requests !== 1) throw new Error(`${label}: expected one export read, saw ${requests}`);
    return Promise.all(pages.map((page) => readFile(join(project, page), "utf8")));
  };

  const published = await build("starter-build", exported, { LACE_BUILD_SITE_URL: siteUrl });
  const homeEntry = exported.entries.find((entry) => entry.path === "/");
  if (
    JSON.stringify(renderedBlockKeys(published[0], homeEntry.id)) !==
    JSON.stringify(homeEntry.blocks.map((block) => block.key))
  )
    throw new Error(
      "starter-build: entry-scoped block evidence differs from the packed main container",
    );
  await run("starter-typecheck", "pnpm", ["typecheck"], { cwd: project });
  await verifyListSettingsStarter(project, workspace);
  const html = published.join("\n");
  for (const type of ["hero", "richText", "image", "quote", "cta"]) {
    if (!html.includes(`data-lace-block="${type}"`))
      throw new Error(`starter-build: missing ${type}`);
  }
  if (!html.includes("https://public.example/lace/api/v1/public/media/post-media"))
    throw new Error("starter-build: public media origin missing");
  if (
    !/<img alt="Lace starter illustration" data-lace-part="media" decoding="async" fetchpriority="high" height="630" loading="eager" sizes="[^"]+" src="\/_astro\/[^"]+\.webp" srcset="[^"]+ 960w, [^"]+ 1200w" style="object-position:30% 20%;[^"]*" width="1200">/u.test(
      html,
    ) ||
    !html.includes(
      '<img alt="A durable media URL" data-lace-part="media" decoding="async" height="600"',
    )
  )
    throw new Error("starter-build: resolved media alt text, dimensions or focal point missing");
  // The fixture home hero links to the anchored, classed call to action.
  if (
    !published[0].includes('<a href="#get-started">See how to start</a>') ||
    !published[0].includes(
      '<aside class="cta cta--highlight" data-lace-block="cta" data-lace-block-key="home-cta" id="get-started">',
    ) ||
    published[0].split('id="get-started"').length !== 2
  )
    throw new Error("starter-build: block anchor, editor class or in-page link missing");
  for (const page of published) {
    if (
      !page.includes('<a class="site-name" href="/">Acceptance Studio</a>') ||
      !page.includes('<p class="site-tagline">Built from the packed starter</p>')
    )
      throw new Error("starter-build: published settings global missing from the site header");
  }
  const header = (page) => page.slice(page.indexOf("<header"), page.indexOf("</header>"));
  for (const [page, current] of [
    [published[0], '<a aria-current="page" data-lace-part="link" href="/">Home</a>'],
    [
      published[1],
      '<a aria-current="page" data-lace-part="link" href="/blog/first-post">First post</a>',
    ],
  ]) {
    const top = header(page);
    if (
      !top.includes(
        '<nav aria-label="Main" class="navigation" data-lace-block="navigation" data-lace-block-key="site-navigation">',
      ) ||
      !top.includes(
        '<details data-lace-part="submenu"><summary data-lace-part="toggle">Writing</summary>',
      ) ||
      !top.includes(current) ||
      top.split("aria-current=").length !== 2 ||
      page.includes('class="site-nav"')
    )
      throw new Error("starter-build: published navigation global missing from the site header");
  }
  const [home, post] = published;
  const gallery = post.match(
    /<section\b(?=[^>]*\bclass="gallery")(?=[^>]*\bdata-lace-block="gallery")(?=[^>]*\bdata-lace-block-key="post-gallery")[^>]*>[\s\S]*?<\/section>/,
  )?.[0];
  const ambientFigure = gallery
    ?.match(/<figure\b[^>]*>/gu)
    ?.some(
      (figure) =>
        /\sdata-lace-video(?=[\s=>])/u.test(figure) &&
        /\sdata-lace-video-instance(?=[\s=>])/u.test(figure) &&
        figure.includes('data-lace-aspect-ratio="1:1"') &&
        figure.includes('data-lace-playback="ambient"'),
    );
  if (
    !gallery ||
    (gallery.match(/<li\b[^>]*data-lace-part="item"[^>]*>\s*<figure\b/g) ?? []).length !== 4 ||
    !gallery.includes('<img alt="Media library description" data-lace-part="media"') ||
    !gallery.includes('<img alt="A quiet desk" data-lace-part="media"') ||
    // The ambient video item ships templates and no live ambient player.
    !ambientFigure ||
    !gallery.includes("<template data-lace-ambient-template>") ||
    !gallery.includes("Watch on Vimeo")
  )
    throw new Error("starter-build: gallery figures or their effective alt text missing");
  if (
    !gallery.includes("data-lace-layout-container") ||
    !gallery.includes('data-lace-layout="grid"') ||
    !gallery.includes('data-lace-wrap="true"') ||
    !gallery.includes('data-lace-preset="auto"') ||
    (gallery.match(/<li\b[^>]*\bdata-lace-layout-item[^>]*>/g) ?? []).length !== 4
  )
    throw new Error("starter-build: gallery list layout hooks missing");
  if (
    !home.includes("<title>Lace starter | Acceptance Studio</title>") ||
    !home.includes('<meta content="Acceptance site description" name="description">') ||
    !home.includes(`<link href="${siteUrl}" rel="canonical">`) ||
    !home.includes(
      '<meta content="https://public.example/lace/api/v1/public/media/hero-media" property="og:image">',
    )
  )
    throw new Error("starter-build: home head metadata from the settings defaults missing");
  if (
    !post.includes(
      '<meta content="How the reference site renders published posts." name="description">',
    ) ||
    !post.includes('<meta content="article" property="og:type">') ||
    !post.includes(`<link href="${siteUrl}blog/first-post" rel="canonical">`)
  )
    throw new Error("starter-build: post head metadata missing");
  const sitemap = await readFile(join(project, "site/dist/sitemap.xml"), "utf8");
  if (
    !sitemap.includes(`<loc>${siteUrl}</loc>`) ||
    !sitemap.includes(`<loc>${siteUrl}blog/first-post</loc>`) ||
    sitemap.split("<loc>").length !== 3
  )
    throw new Error("starter-build: sitemap.xml does not list the home page and the post");
  if (
    (await readFile(join(project, "site/dist/robots.txt"), "utf8")) !==
    `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}sitemap.xml\n`
  )
    throw new Error("starter-build: robots.txt does not name the sitemap");
  await scanTree(join(project, "site/dist"), secretValues, "starter static output");

  // Without a published global the header falls back to the layout's static values.
  // A first export page always carries `globals`; an empty list means none is published.
  const withoutGlobals = { ...exported, globals: [] };
  for (const page of await build("starter-build-without-globals", withoutGlobals, {
    LACE_BUILD_SITE_URL: "",
  })) {
    if (
      !page.includes('<a class="site-name" href="/">Lace starter</a>') ||
      page.includes('<p class="site-tagline">') ||
      page.includes("Acceptance Studio")
    )
      throw new Error("starter-build-without-globals: static site header fallback missing");
    const top = page.slice(page.indexOf("<header"), page.indexOf("</header>"));
    if (
      !top.includes(
        '<nav aria-label="Main" class="site-nav"><ul><li><a href="/">Home</a></li></ul></nav>',
      ) ||
      top.includes("data-lace-block")
    )
      throw new Error("starter-build-without-globals: static navigation fallback missing");
    if (!page.includes("<title>") || page.includes('rel="canonical"') || page.includes("og:url"))
      throw new Error("starter-build-without-globals: head metadata without a site URL is wrong");
  }
  if (await stat(join(project, "site/dist/sitemap.xml")).catch(() => undefined))
    throw new Error("starter-build-without-globals: sitemap.xml written without a site URL");
  if (
    (await readFile(join(project, "site/dist/robots.txt"), "utf8")) !== "User-agent: *\nAllow: /\n"
  )
    throw new Error("starter-build-without-globals: robots.txt is not allow-all without a sitemap");
  await scanTree(join(project, "site/dist"), secretValues, "starter static output");
  // Extra image cases run only after the baseline markup/SEO assertions.
  const imageExport = structuredClone(exported);
  const cases = [
    [
      "photo",
      "image/jpeg",
      2400,
      1600,
      await sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#3a6" } })
        .jpeg()
        .toBuffer(),
    ],
    [
      "transparent",
      "image/png",
      320,
      240,
      await sharp({
        create: {
          width: 320,
          height: 240,
          channels: 4,
          background: { r: 10, g: 20, b: 30, alpha: 0.5 },
        },
      })
        .png()
        .toBuffer(),
    ],
    ["gif", "image/gif", 320, 240, await gifFixtureFrames()],
    [
      "missing",
      "image/jpeg",
      800,
      600,
      await sharp({ create: { width: 800, height: 600, channels: 3, background: "#5588cc" } })
        .jpeg()
        .toBuffer(),
    ],
  ];
  for (const [name, mimeType, width, height, bytes] of cases) {
    const id = `image-delivery-${name}`;
    starterMedia.set(id, bytes);
    if (name === "photo" || name === "transparent")
      thumbnails.set(id, await fixtureThumbnail(sharp, bytes));
    imageExport.media[id] = {
      id,
      mimeType,
      width,
      height,
      alt: name,
      caption: null,
      focalPoint: null,
      url: `https://public.example/lace/api/v1/public/media/${id}`,
    };
    imageExport.entries[0].blocks.push({
      type: "image",
      schemaVersion: 4,
      key: id,
      position: 10000 + imageExport.entries[0].blocks.length,
      data: { media: id, ...(name === "gif" ? { link: "/image-destination" } : {}) },
      settings: { lightbox: true },
    });
  }
  imageExport.entries[0].blocks.push({
    type: "gallery",
    schemaVersion: 6,
    key: "image-delivery-gallery",
    position: 20000,
    data: {
      images: [
        { media: "image-delivery-photo", link: "/gallery-destination" },
        { media: "image-delivery-transparent" },
        {
          kind: "video",
          videoUrl: "https://youtu.be/dQw4w9WgXcQ",
          videoTitle: "RC1 ambient gallery",
          aspectRatio: "4:3",
          playback: "ambient",
        },
      ],
    },
    settings: { lightbox: true },
  });
  imageExport.entries[0].blocks.push({
    type: "videoEmbed",
    schemaVersion: 2,
    key: "image-delivery-poster",
    position: 21000,
    data: {
      url: "https://youtu.be/dQw4w9WgXcQ",
      title: "Image delivery poster",
      poster: "image-delivery-photo",
    },
    settings: {},
  });
  const optimized = await build("image-delivery-starter-images", imageExport, {
    LACE_BUILD_SITE_URL: siteUrl,
  });
  await verifyImageDelivery(project, optimized[0]);
  await verifyListSettingsStarter(project, workspace, { gallery: true });
  const repeated = await build("image-delivery-starter-images-warm", imageExport, {
    LACE_BUILD_SITE_URL: siteUrl,
  });
  if (optimized[0] !== repeated[0]) throw new Error("Image cache changed rendered output");
  await verifyImageDelivery(project, repeated[0]);
  const cold = imageRequests.get("image-delivery-starter-images");
  const warm = imageRequests.get("image-delivery-starter-images-warm");
  assertBuildThumbnailReads(
    cold.thumbnails.filter(({ id }) => id.startsWith("image-delivery-")),
    {
      "image-delivery-photo": 200,
      "image-delivery-transparent": 200,
      "image-delivery-missing": 404,
    },
  );
  assertBuildThumbnailReads(
    warm.thumbnails.filter(({ id }) => id.startsWith("image-delivery-")),
    {
      "image-delivery-photo": 304,
      "image-delivery-transparent": 200,
      "image-delivery-missing": 404,
    },
  );
  const builtOriginals = cold.originals.filter((id) => id.startsWith("image-delivery-")).sort();
  if (
    JSON.stringify(builtOriginals) !==
      JSON.stringify(cases.map(([name]) => `image-delivery-${name}`).sort()) ||
    warm.originals.length !== 0
  )
    throw new Error("starter-build: unexpected build-side original requests");
  for (const html of [...optimized, ...repeated]) {
    if (html.includes("/build-media/"))
      throw new Error("starter-build: thumbnail URL in static HTML");
  }
  await scanTree(join(project, "site/dist"), secretValues, "starter thumbnail static output");
  console.info("MP2 packed starter requests", JSON.stringify({ cold, warm }));
  await validateImportSample({ project, run, workspace });
  const references = await buildReferenceSite(
    referenceSiteExport(),
    undefined,
    join(project, "site/node_modules"),
  );
  if (!references.html.includes("<ol><li>Clara</li><li>Anna</li><li>Boris</li></ol>"))
    throw new Error(
      "starter-build: the packed site did not resolve the selected route-less records in order",
    );
  console.info(
    "Packed starter installed, typechecked and built every built-in block, block anchors, site navigation and SEO output with and without published globals and a site URL, and validated the import sample",
  );
}

async function environmentPreparation(project) {
  const diagnosticStart = capturedDiagnostics.length;
  const example = await readFile(join(project, ".env.example"), "utf8");
  const output = await run("env-prepare", "pnpm", ["env:prepare", "--json"], {
    cwd: project,
    env: { LACE_DATABASE_PATH: "", LACE_AUTH_SECRET: "ignored-process-credential" },
  });
  const resultLine = output.trim().split("\n").at(-1);
  const result = JSON.parse(resultLine);
  if (result.ok !== true || result.code !== "ENV_PREPARED")
    throw new Error("env-prepare: unexpected success response");
  const bytes = await readFile(join(project, ".env"), "utf8");
  const values = parseEnv(bytes);
  const credentials = [
    "LACE_AUTH_SECRET",
    "LACE_MINIO_ROOT_ACCESS_KEY",
    "LACE_MINIO_ROOT_SECRET",
    "LACE_BUILDER_SECRET",
  ];
  for (const name of credentials) {
    const format = name === "LACE_MINIO_ROOT_ACCESS_KEY" ? /^[A-Za-z0-9]{20}$/u : /^[a-f0-9]{64}$/u;
    if (!format.test(values[name] ?? "")) throw new Error(`env-prepare: invalid ${name} format`);
    secretValues.add(values[name]);
  }
  if (new Set(credentials.map((name) => values[name])).size !== 4 || values.LACE_BUILD_TOKEN !== "")
    throw new Error("env-prepare: credentials are not independent or build token is populated");
  for (const [name, value] of Object.entries(parseEnv(example))) {
    if (!credentials.includes(name) && values[name] !== value)
      throw new Error(`env-prepare: changed template setting ${name}`);
  }
  const scrub = (text) =>
    text.replace(
      /^(LACE_(?:AUTH_SECRET|MINIO_ROOT_ACCESS_KEY|MINIO_ROOT_SECRET|BUILDER_SECRET))=.*$/gmu,
      "$1=",
    );
  if (scrub(bytes) !== scrub(example))
    throw new Error("env-prepare: unrelated template bytes changed");
  if (process.platform !== "win32" && ((await stat(join(project, ".env"))).mode & 0o777) !== 0o600)
    throw new Error("env-prepare: unsafe file permissions");
  // Capture expected nonzero CLI status without making the acceptance wrapper fail.
  const repeat = JSON.parse(
    await run(
      "env-prepare-repeat",
      "node",
      [
        "--input-type=module",
        "-e",
        `
    import { spawnSync } from 'node:child_process';
    const result = spawnSync(process.execPath, ['node_modules/@lacecms/cli/dist/bin.js', 'env', 'prepare', '--json'], { encoding: 'utf8' });
    console.info(JSON.stringify({ status: result.status, stdout: result.stdout, stderr: result.stderr }));
  `,
      ],
      { cwd: project },
    ),
  );
  const failure = JSON.parse(repeat.stdout);
  if (
    repeat.status !== 6 ||
    repeat.stderr !== "" ||
    repeat.stdout.trim().split("\n").length !== 1 ||
    failure.code !== "OPERATION_FAILED" ||
    failure.operation !== "env prepare" ||
    !failure.reason ||
    !failure.nextAction
  )
    throw new Error("env-prepare: repeat did not return the sanitized refusal contract");
  if ((await readFile(join(project, ".env"), "utf8")) !== bytes)
    throw new Error("env-prepare: repeat changed configuration");
  if ((await readdir(project)).some((name) => name.startsWith(".lace-env-")))
    throw new Error("env-prepare: normal operation left staging files");
  for (const diagnostic of capturedDiagnostics.slice(diagnosticStart))
    assertSecretFree(diagnostic, secretValues, "environment preparation output");
  await packedDoctor(project, false);
  await run("prepared-db-migrate", "pnpm", ["db:migrate", "--json"], { cwd: project });
  await run("prepared-db-migrate-repeat", "pnpm", ["db:migrate", "--json"], { cwd: project });
  await packedDoctor(project, true);
  if ((await readFile(join(project, ".env"), "utf8")) !== bytes)
    throw new Error("env-prepare: migrations changed environment");
  console.info(
    "Packed consumer environment preparation, secrecy, preservation and migrations passed",
  );
}

async function doctorSnapshot(project, prefix = "") {
  const snapshot = {};
  for (const entry of await readdir(join(project, prefix), { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "acceptance-packages") continue;
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(snapshot, await doctorSnapshot(project, name));
    else if (entry.isFile())
      snapshot[name] = createHash("sha256")
        .update(await readFile(join(project, name)))
        .digest("hex");
  }
  return snapshot;
}

async function packedDoctor(project, migrated) {
  // Controlled daemon/version fixtures are external to the installation. They
  // never start services, and prove installed CLI behavior without Docker.
  const fixture = await mkdtemp(join(tmpdir(), "lace-doctor-tools-"));
  temporaryPaths.push(fixture);
  await writeFile(
    join(fixture, "docker"),
    '#!/bin/sh\ncase "$1" in\ncompose) echo 2.40.0 ;;\ninfo) echo 28.0.0 ;;\n*) exit 17 ;;\nesac\n',
    { mode: 0o755 },
  );
  const invoke = async (label, stage, env = {}) => {
    const before = await doctorSnapshot(project);
    const output = JSON.parse(
      await run(
        `doctor-${label}`,
        "node",
        [
          "--input-type=module",
          "-e",
          `
      import {spawnSync} from 'node:child_process';
      const result = spawnSync(process.execPath, ['node_modules/@lacecms/cli/dist/bin.js', 'doctor', '--target', 'node', '--mode', 'compose', '--stage', process.argv[1], '--json'], {encoding:'utf8'});
      console.info(JSON.stringify({status:result.status,stdout:result.stdout,stderr:result.stderr}));
    `,
          stage,
        ],
        { cwd: project, env: { ...env, PATH: `${fixture}:${process.env.PATH}` } },
      ),
    );
    const report = JSON.parse(output.stdout);
    if (
      output.stderr !== "" ||
      output.stdout.trim().split("\n").length !== 1 ||
      report.operation !== "doctor"
    )
      throw new Error("doctor: invalid packaged JSON contract");
    if (JSON.stringify(await doctorSnapshot(project)) !== JSON.stringify(before))
      throw new Error("doctor: installation files changed");
    assertSecretFree(output.stdout, secretValues, "doctor output");
    return { status: output.status, report };
  };
  const offlineUrl = `http://127.0.0.1:${await freePort()}/`;
  if (!migrated) {
    const initial = await invoke("initial", "setup", {
      LACE_API_BASE_URL: offlineUrl,
      LACE_BUILD_TOKEN: "",
    });
    if (
      initial.status !== 0 ||
      !initial.report.data.checks.some(
        (check) => check.id === "migrations" && check.status === "expected",
      )
    )
      throw new Error("doctor: initial setup was not classified as expected");
    const missing = await invoke("missing-settings", "setup", {
      LACE_API_BASE_URL: offlineUrl,
      LACE_AUTH_SECRET: "",
    });
    if (missing.status !== 4) throw new Error("doctor: missing settings exit was not 4");
    return;
  }
  const wal = await invoke("offline-wal", "ready", { LACE_API_BASE_URL: offlineUrl });
  if (
    wal.status !== 6 ||
    !wal.report.data.checks.some(
      (check) => check.id === "migrations" && check.code === "DATABASE_UNAVAILABLE",
    )
  )
    throw new Error("doctor: WAL safety failure was not reported");
  // Explicit fixture preparation, outside doctor: inspect an offline rollback
  // journal ledger without modifying any published artifact or live service.
  await run(
    "doctor-fixture-checkpoint",
    "node",
    [
      "--disable-warning=ExperimentalWarning",
      "--env-file=.env",
      "--input-type=module",
      "-e",
      `
    import {DatabaseSync} from 'node:sqlite';
    const database = new DatabaseSync(process.env.LACE_DATABASE_PATH);
    database.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;');
    database.close();
  `,
    ],
    { cwd: project },
  );
  const server = createHttpServer((request, response) => {
    response.writeHead(request.url === "/health/ready" ? 200 : 404, {
      "content-type": "application/json",
    });
    response.end(JSON.stringify({ status: "ready" }));
  });
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", done);
  });
  const token = randomBytes(32).toString("hex");
  secretValues.add(token);
  try {
    const ready = await invoke("ready", "ready", {
      LACE_API_BASE_URL: `http://127.0.0.1:${server.address().port}/`,
      LACE_BUILD_TOKEN: token,
    });
    if (ready.status !== 0 || ready.report.data.checks.some((check) => check.status === "fail"))
      throw new Error("doctor: ready packed installation failed");
    const packagePath = join(project, "package.json");
    const original = await readFile(packagePath, "utf8");
    try {
      const metadata = JSON.parse(original);
      metadata.engines.node = ">=99";
      await writeFile(packagePath, `${JSON.stringify(metadata, null, 2)}\n`);
      if (
        (await invoke("consumer-engines", "setup", { LACE_API_BASE_URL: offlineUrl })).status !== 4
      )
        throw new Error("doctor: packed CLI ignored consumer engines");
    } finally {
      await writeFile(packagePath, original);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
  console.info(
    "Packed consumer doctor verified setup/ready, offline WAL, missing settings, consumer engines, secrecy and unchanged installation bytes",
  );
}

async function expectDenied(base, path, options = {}, statuses = [401, 403]) {
  const response = await fetch(new URL(path, base), {
    ...options,
    headers: {
      ...(options.json ? { "content-type": "application/json" } : {}),
      ...options.headers,
    },
    ...(options.json ? { body: JSON.stringify(options.json) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  if (!statuses.includes(response.status))
    throw new Error(`Authorization boundary failed: ${path}: ${response.status}`);
}

/**
 * Signs in like a well-behaved client: Better Auth allows three sign-ins per
 * ten seconds, and one acceptance client signs in several roles in a row, so a
 * 429 is honored by waiting for its advertised retry delay (at most once, 60s).
 */
async function signInHonoringRetry(base, email, password) {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(new URL("/api/auth/sign-in/email", base), {
      method: "POST",
      headers: { "content-type": "application/json", origin: base.slice(0, -1) },
      body: JSON.stringify({ email, password }),
    });
    await response.arrayBuffer();
    if (response.ok) return response;
    const retryAfter = Number(
      response.headers.get("x-retry-after") ?? response.headers.get("retry-after"),
    );
    if (response.status !== 429 || attempt > 0 || !(retryAfter > 0 && retryAfter <= 60))
      throw new Error(`HTTP /api/auth/sign-in/email: status ${response.status}`);
    console.info(`Acceptance: sign-in rate limited; retrying after ${retryAfter}s`);
    await new Promise((resolve) => setTimeout(resolve, (retryAfter + 1) * 1000));
  }
}

async function securityJourney(context, session) {
  const { base, cookie, entryId, buildToken, token, email, password } = session;
  await consumerSecurityProbes({ base, cookie, png: session.png });
  for (const script of ["db:migrate", "content:sync", "auth:bootstrap"]) {
    const denied = runStatus(`security-live-host-${script}`, "pnpm", [script, "--json"], {
      cwd: context.project,
    });
    const refusal = JSON.parse(denied.stdout.trim().split("\n").at(-1));
    if (
      denied.status !== 6 ||
      refusal.code !== "OPERATION_FAILED" ||
      !/running Compose/u.test(refusal.reason ?? "") ||
      "token" in (refusal.data ?? {})
    )
      throw new Error("Exact consumer host maintenance guard failed");
  }
  console.info(
    "Security exact consumer: live Compose host maintenance refused before database access",
  );
  const exportPath = "/api/v1/public/build-export";
  const auth = { authorization: `Bearer ${buildToken}` };
  const before = await readExport(base, buildToken);
  for (const headers of [{}, auth]) {
    for (const path of [
      "/api/v1/admin/content-models",
      `/api/v1/admin/entries/${entryId}`,
      "/api/v1/admin/users",
      "/api/v1/admin/site-builds",
    ])
      await expectDenied(base, path, { headers });
    await expectDenied(base, `/api/v1/admin/entries/${entryId}/publish`, {
      method: "POST",
      headers,
      json: { expectedRevision: 2 },
    });
  }
  await expectDenied(base, exportPath);
  await expectDenied(base, exportPath, { headers: { cookie } });
  await expectDenied(
    base,
    "/api/v1/setup/admin",
    {
      method: "POST",
      json: { token, email, password },
    },
    [404],
  );
  for (const role of ["editor", "viewer"]) {
    const roleEmail = `${role}@lace.test`;
    const rolePassword = randomBytes(24).toString("hex");
    secretValues.add(rolePassword);
    // The consumer runs with email provider `none`, so the invitation returns its link once.
    const invited = await request(base, "/api/v1/admin/invitations", {
      method: "POST",
      headers: { cookie },
      json: { email: roleEmail, role },
    });
    const inviteToken = invited.body?.link?.split("#token=")[1];
    if (invited.body?.delivery?.status === "sent" || !inviteToken)
      throw new Error(`${role} invitation: copy-once link missing`);
    secretValues.add(inviteToken);
    await request(base, "/api/v1/invitations/accept", {
      method: "POST",
      json: { password: rolePassword, token: inviteToken },
    });
    const login = await signInHonoringRetry(base, roleEmail, rolePassword);
    const roleCookie = login.headers.getSetCookie()[0]?.split(";")[0];
    if (!roleCookie) throw new Error(`${role} login: session missing`);
    secretValues.add(roleCookie);
    await expectDenied(
      base,
      `/api/v1/admin/entries/${entryId}/publish`,
      {
        method: "POST",
        headers: { cookie: roleCookie },
        json: { expectedRevision: 2 },
      },
      [403],
    );
    await expectDenied(base, "/api/v1/admin/users", { headers: { cookie: roleCookie } }, [403]);
    await expectDenied(
      base,
      "/api/v1/admin/builds",
      {
        method: "POST",
        headers: { cookie: roleCookie },
        json: {},
      },
      [403],
    );
  }
  const listing = await request(base, "/api/v1/admin/api-tokens", { headers: { cookie } });
  assertSecretFree(JSON.stringify(listing.body), [buildToken], "token listing");
  await request(base, `/api/v1/admin/entries/${entryId}/draft`, {
    method: "PUT",
    headers: { cookie },
    json: {
      expectedRevision: 2,
      blocks: session.blocks.map((block) =>
        block.type === "hero"
          ? { ...block, data: { ...block.data, heading: "Unpublished draft hero" } }
          : block,
      ),
      fields: { summary: "Private draft" },
      slug: "acceptance",
      title: "Unpublished consumer draft",
    },
  });
  const after = await readExport(base, buildToken);
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw new Error("Denied publication or later draft changed published export");
  await run("draft-isolation-build", "pnpm", ["build"], {
    cwd: context.project,
    env: {
      LACE_API_BASE_URL: base,
      LACE_PUBLIC_BASE_URL: base,
      LACE_BUILD_TOKEN: buildToken,
      ASTRO_TELEMETRY_DISABLED: "1",
    },
  });
  const html = await readFile(
    join(context.project, "site/dist/blog/acceptance/index.html"),
    "utf8",
  );
  if (!html.includes("Published acceptance title") || html.includes("Unpublished consumer draft"))
    throw new Error("Unpublished draft altered generated HTML");
  console.info(
    "Roles, anonymous access, scoped build credentials and later-draft isolation passed",
  );
}

/** Applies changed `context.values` to `.env` in place, keeping comments and other settings. */
async function writeEnvironment(context) {
  const path = join(context.project, ".env");
  const text = await readFile(path, "utf8");
  const current = parseEnv(text);
  const changed = Object.fromEntries(
    Object.entries(context.values).filter(([name, value]) => current[name] !== value),
  );
  await writeFile(path, updateEnvironment(text, changed));
}

async function waitBuild(session, predicate, accelerate = false) {
  const deadline = Date.now() + 12 * 60_000;
  while (Date.now() < deadline) {
    if (accelerate) {
      // Only this disposable project's retry schedule changes; content and attempt policy do not.
      await compose("advance-test-retry", [
        "exec",
        "-T",
        "api",
        "node",
        "--input-type=module",
        "-e",
        "const {openNodeDatabase}=await import('@lacecms/platform-node');const db=openNodeDatabase('/data/lace.sqlite');db.connection.prepare(\"update outbox_events set available_at=0 where type='site.build.requested' and processed_at is null and attempts > 0\").run();db.connection.close();",
      ]);
    }
    const history = await request(session.base, "/api/v1/admin/site-builds", {
      headers: { cookie: session.cookie },
    });
    const match = history.body.items.find(predicate);
    if (match) return match;
    await new Promise((resolve) => setTimeout(resolve, accelerate ? 2000 : 1000));
  }
  throw new Error("Timed out waiting for durable consumer build state");
}

async function recoveryJourney(context, session) {
  const first = await waitBuild(session, (build) => build.status === "succeeded");
  const url = `http://127.0.0.1:${context.httpPort}/blog/acceptance/`;
  const previous = await (await fetch(url)).text();
  await compose("pause-dispatcher", ["stop", "dispatcher"]);
  const invalidToken = randomBytes(32).toString("hex");
  secretValues.add(invalidToken);
  context.values.LACE_BUILD_TOKEN = invalidToken;
  await writeEnvironment(context);
  await compose("invalid-builder-credential", [
    "up",
    "--detach",
    "--wait",
    "--force-recreate",
    "builder",
  ]);
  // Publish the already verified later draft as a new state for the failed/retried release.
  await request(session.base, `/api/v1/admin/entries/${session.entryId}/publish`, {
    method: "POST",
    headers: { cookie: session.cookie },
    json: { expectedRevision: 3 },
  });
  await compose("resume-dispatcher", ["start", "dispatcher"]);
  const failed = await waitBuild(
    session,
    (build) => build.id !== first.id && build.status === "failed",
    true,
  );
  const oldResponse = await fetch(url);
  if (!oldResponse.ok || (await oldResponse.text()) !== previous)
    throw new Error("Failed build replaced previous served release");
  context.values.LACE_BUILD_TOKEN = session.buildToken;
  await writeEnvironment(context);
  await compose("restore-builder-credential", [
    "up",
    "--detach",
    "--wait",
    "--force-recreate",
    "builder",
  ]);
  await request(session.base, `/api/v1/admin/builds/${failed.id}/retry`, {
    method: "POST",
    headers: { cookie: session.cookie },
    json: {},
  });
  const retried = await waitBuild(
    session,
    (build) => build.id !== first.id && build.status === "succeeded",
  );
  const recovered = await fetch(url);
  if (!recovered.ok || !(await recovered.text()).includes("Unpublished consumer draft"))
    throw new Error("Retried release is not served");
  context.buildEvidence = {
    first: first.id,
    failed: failed.id,
    retried: retried.id,
    firstVersion: first.targetVersion,
    recoveredVersion: retried.targetVersion,
  };
  console.info(
    "Compose successful release, terminal failure, old-release preservation and explicit retry passed",
  );
}

async function persistenceJourney(context, session) {
  const headers = { cookie: session.cookie };
  const draftPath = `/api/v1/admin/entries/${session.entryId}`;
  const draft = (await request(session.base, draftPath, { headers })).body;
  const exported = await readExport(session.base, session.buildToken);
  await compose("persist-stop", ["down", "--remove-orphans"]);
  await compose("persist-recreate", ["up", "--detach", "--wait"], { timeoutMs: 10 * 60_000 });
  if (
    JSON.stringify(draft) !==
    JSON.stringify((await request(session.base, draftPath, { headers })).body)
  )
    throw new Error("Database draft did not persist across recreation");
  const next = await readExport(session.base, session.buildToken);
  if (JSON.stringify(next) !== JSON.stringify(exported))
    throw new Error("Published database state did not persist");
  const media = await fetch(new URL(`/api/v1/public/media/${session.mediaId}`, session.base));
  if (!media.ok || !Buffer.from(await media.arrayBuffer()).equals(session.png))
    throw new Error("Uploaded object bytes did not persist");
  const served = await fetch(`http://127.0.0.1:${context.httpPort}/blog/acceptance/`);
  if (!served.ok || !(await served.text()).includes("Unpublished consumer draft"))
    throw new Error("Static release did not persist");
  console.info(
    "Recreated services retained drafts, published export, object bytes and static release",
  );
}

async function inspectShipping(context, label = "initial") {
  const { project, parent, releaseArtifacts, shipping } = context;
  const substituted = new Set(["package.json", "site/package.json", "pnpm-workspace.yaml"]);
  for (const file of shipping.tree) {
    await scanFile(join(project, file), secretValues, `generated ${file}`);
    if (!substituted.has(file)) {
      const bytes = await readFile(join(project, file));
      if (file === "lace.config.ts" && context.listSettingsConfiguration) {
        // Only the reviewed consumer query configuration may differ from shipping bytes.
        const configured = context.listSettingsConfiguration;
        if (
          createHash("sha256").update(configured.before).digest("hex") !== shipping.digests[file] ||
          bytes.toString("utf8") !== configured.after
        )
          throw new Error("Unreviewed consumer query configuration change");
      } else if (file === ".lace/manifest.json") {
        if (bytes.toString("utf8") !== shipping.manifest)
          throw new Error("Consumer installation changed ownership metadata");
      } else if (createHash("sha256").update(bytes).digest("hex") !== shipping.digests[file]) {
        throw new Error(`Undocumented consumer patch: ${file}`);
      }
    }
  }
  for (const root of releaseArtifacts.extracted)
    await scanTree(root, secretValues, "packed package");
  await scanTree(join(project, "site/dist"), secretValues, "static output");
  const output = join(parent, `served-output-${label}`);
  await mkdir(output);
  await compose("inspect-served-static", ["cp", "builder:/output/.", output]);
  await scanTree(output, secretValues, "served static releases");
  for (const record of Object.values(releaseArtifacts.images)) {
    const metadata = await run("scan-image-config", "docker", ["image", "inspect", record.imageId]);
    assertSecretFree(metadata, secretValues, `${record.kind} image configuration`);
    await run("scan-image-private-keys", "docker", [
      "run",
      "--rm",
      "--network",
      "none",
      "--user",
      "0:0",
      "--entrypoint",
      "node",
      record.imageId,
      "--input-type=module",
      "-e",
      String.raw`
      import { readdir, readFile } from 'node:fs/promises';
      async function inspect(path) {
        for (const entry of await readdir(path, {withFileTypes:true})) {
          const child = path + '/' + entry.name;
          if (entry.isDirectory()) await inspect(child);
          else if (entry.isFile()) {
            const bytes = await readFile(child);
            if (['.npmrc','npmrc'].includes(entry.name) && /(?:_auth(?:Token)?|_password|username|password)\s*=/iu.test(bytes.toString('utf8')))
              throw new Error('Registry authentication directive found in image');
            if (!bytes.includes(0) && /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]{64,}-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u.test(bytes.toString('utf8')))
              throw new Error('Private key material found in image text file');
          }
        }
      }
      for (const root of ['/opt','/usr','/etc','/root']) await inspect(root);
    `,
    ]);
    const id = (await run("image-scan-create", "docker", ["create", record.imageId])).trim();
    try {
      const archive = join(parent, `${record.kind}-filesystem.tar`);
      await run("image-scan-export", "docker", ["export", "--output", archive, id]);
      await scanFile(archive, secretValues, `${record.kind} image filesystem`);
      const listing = await run("image-scan-files", "tar", ["-tf", archive]);
      assertImageFileList(listing, record.kind);
    } finally {
      await run("image-scan-remove", "docker", ["rm", id]);
    }
  }
  const logs = await compose("scan-service-diagnostics", ["logs", "--no-color"]);
  assertSecretFree(logs, secretValues, "service diagnostics");
  for (const output of capturedDiagnostics)
    assertSecretFree(output, secretValues, "captured diagnostics");
  console.info(
    "Generated files, packages, images, static releases and diagnostics passed secret exclusion",
  );
}

/**
 * The recovery journey publishes the later draft. The feedback journeys start
 * from the Node journey's published post, as in the workspace suite, so publish
 * its title again and wait until Compose serves that version.
 */
async function restorePublishedBaseline(session) {
  const headers = { cookie: session.cookie };
  const path = `/api/v1/admin/entries/${session.entryId}`;
  const { body: entry } = await request(session.base, path, { headers });
  const saved = await request(session.base, `${path}/draft`, {
    method: "PUT",
    headers,
    json: {
      blocks: entry.draft.blocks,
      expectedRevision: entry.draft.revision,
      fields: entry.draft.fields,
      slug: entry.draft.slug,
      title: "Published acceptance title",
    },
  });
  const published = await request(session.base, `${path}/publish`, {
    method: "POST",
    headers,
    json: { expectedRevision: saved.body.draft.revision },
  });
  const targetVersion = published.body.build.targetVersion;
  await waitBuild(
    session,
    (build) => build.targetVersion === targetVersion && build.status === "succeeded",
  );
  console.info(`Published baseline restored and built (version ${targetVersion})`);
}

/**
 * The onboarding feedback consumer journeys after the Node consumer, in order.
 * Both the workspace suite (`all`) and exact-artifact acceptance (`release`) run them.
 */
async function feedbackJourneys(parent, context, session, tarballs, upgradeOperations) {
  await cloudflarePagesSmoke(context, tarballs);
  await publicationVisibilityJourney(context, session, { request, run, secretValues });
  await existingSiteJourney(parent, {
    generator: generatorBin,
    installPackedConsumer: (target) => installPackedConsumer(target, tarballs),
    run,
    secretValues,
    workspace,
  });
  await cloudflareConsumerJourney(parent, cloudflareOperations(tarballs));
  await templateUpgradeJourney(parent, upgradeOperations);
  for (const output of capturedDiagnostics)
    assertSecretFree(output, secretValues, "captured diagnostics");
  return [
    "snapshots",
    "node-development-guide-browser",
    "compose-release",
    "cloudflare-pages-preview",
    "publication-visibility",
    "existing-astro",
    "cloudflare-consumer",
    "cloudflare-pages-tracking",
    "template-upgrade",
  ];
}

/**
 * The packed Cloudflare credential journey: the installed CLI keeps remote
 * credentials in the explicit operator file and preflight reports dotenv/shell
 * shadowing with stubbed providers, and the Worker bundles without an account.
 */
async function credentialsJourney(parent, tarballs) {
  const project = join(parent, "credentials", "acceptance-site");
  await mkdir(dirname(project), { recursive: true });
  await run("credentials-generate", "node", [generatorBin, "create", project, "--cloudflare"]);
  await installPackedConsumer(project, tarballs);
  await copyFile(
    join(workspace, "scripts/cloudflare-credentials-harness.mjs"),
    join(project, "credentials-harness.mjs"),
  );
  await run("credentials-packed-contract", "node", ["credentials-harness.mjs"], { cwd: project });
  await run("credentials-worker-bundle", "pnpm", ["cf:build"], { cwd: project });
  return project;
}

/**
 * The packed-consumer regressions after the onboarding journeys, with the
 * same packages, generator and images: block order and weak ETags on the
 * running Compose release, then (after it stops) builder source diagnostics on
 * the existing-site consumer and the credential journey. Pages tracking and the
 * scenario-guide contracts run inside the journeys above.
 */
async function fieldTrialJourneys(parent, context, session, tarballs) {
  const operations = { request, run, secretValues, waitBuild, workspace };
  await blockOrderJourney(context, session, operations);
  await weakEtagJourney(context, session, operations);
  if (context.shipping) await listSettingsNodeJourney(context, session);
  await compose("compose-release-down", ["down", "--volumes", "--remove-orphans"], {
    timeoutMs: 3 * 60_000,
  });
  await builderDiagnosticsJourney(parent, {
    // `feedbackJourneys` already connected the existing-site consumer under `parent`.
    existingJourney: undefined,
    releaseArtifacts: context.releaseArtifacts ?? {
      images: {
        api: { imageId: context.images.api },
        builder: { imageId: context.images.builder },
      },
    },
    prepareCompose,
    compose,
    run,
    request,
    writeEnvironment,
    waitApiReady,
    secretValues,
    workspace,
  });
  await credentialsJourney(parent, tarballs);
  for (const output of capturedDiagnostics)
    assertSecretFree(output, secretValues, "captured diagnostics");
  return [
    "scenario-guides",
    "block-order",
    "weak-etag",
    "builder-source-diagnostics",
    "cloudflare-credentials",
  ];
}

async function listSettingsNodeJourney(context, session) {
  const { parent, project } = context;
  const tls = await tlsEdgeProxy({
    parent,
    upstream: `http://127.0.0.1:${context.httpPort}/`,
    run,
    workspace,
    secretValues,
  });
  try {
    await listSettingsMcpProxyJourney({
      ...session,
      workspace,
      base: tls.base,
      fetch: tls.fetch,
      project,
      secretValues,
      run,
      enable: async () => {
        context.values.LACE_MCP_ENABLED = "true";
        context.values.LACE_EMAIL_PROVIDER = "";
        context.values.LACE_EMAIL_FROM = "";
        context.values.LACE_PUBLIC_BASE_URL = tls.base;
        await writeEnvironment(context);
        await compose("list-settings-mcp-proxy-enable-mcp", [
          "up",
          "-d",
          "--force-recreate",
          "api",
          "dispatcher",
        ]);
        await waitApiReady(session.base);
      },
    });
  } finally {
    await tls.close();
  }
  await inspectShipping(context, "after-list-settings-mcp-proxy");
}

async function main() {
  const phase = process.argv[2] ?? "all";
  const usePrebuilt = process.argv[3] === "--prebuilt";
  if (usePrebuilt && (process.argv.length !== 5 || !["starter", "existing-site"].includes(phase))) {
    throw new Error("--prebuilt <workspace-build-directory> requires starter or existing-site");
  }
  if (
    ![
      "release",
      "release-mcp",
      "packages",
      "node",
      "all",
      "build-site",
      "builder-diagnostics",
      "backup-restore",
      "cloudflare",
      "existing-site",
      "publication-visibility",
      "snapshots",
      "starter",
      "self-test",
      "upgrade",
      "credentials",
      "field-trial",
      "draft-preview",
      "upgrade-node",
      "upgrade-cloudflare",
    ].includes(phase)
  ) {
    throw new Error(`Unknown acceptance phase: ${phase}`);
  }
  // The regression suite counts only real outcomes; observed mismatches must fail it.
  if (phase === "all" && process.env.LACE_VISIBILITY_OBSERVE === "1")
    throw new Error("The full acceptance cannot run with LACE_VISIBILITY_OBSERVE=1");
  const parent = await mkdtemp(join(tmpdir(), "lace-generated-acceptance-"));
  temporaryPaths.push(parent);
  if (phase === "self-test") {
    await run("forced-failure", process.execPath, [
      "-e",
      "console.error(process.env.LACE_ACCEPTANCE_SECRET_SENTINEL); process.exit(17)",
    ]);
    return;
  }
  await pinAcceptancePnpm(workspace, parent, run);
  if (phase === "snapshots") {
    await run("build-generator", "pnpm", ["--filter", "create-lace", "build"]);
    await verifySnapshots(parent, process.argv.includes("--update"));
    return;
  }
  if (phase === "release" || phase === "release-mcp") {
    const args = process.argv.slice(3);
    if (args.length !== 2 || args[0] !== "--artifacts")
      throw new Error("release acceptance requires --artifacts <prepared-directory>");
    const artifactDirectory = resolve(args[1]);
    if (
      (
        await run("acceptance-harness-clean", "git", [
          "status",
          "--porcelain",
          "--",
          "scripts",
          "packages/test-utils",
        ])
      ).trim()
    )
      throw new Error("Commit reviewed acceptance scripts before recording a harness revision");
    const harnessRevision = (
      await run("acceptance-harness-revision", "git", ["rev-parse", "HEAD"])
    ).trim();
    releaseLock = await acquireArtifactLock(artifactDirectory, "acceptance");
    try {
      await stat(join(artifactDirectory, "acceptance.json"));
      throw new Error("Acceptance already saved; preserve it or select a separate prepared set");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    // Host-side probes import built helpers. Generated projects still install
    // their runtime dependencies exclusively from the saved artifacts below.
    await run("build-release-harness", "pnpm", ["build"]);
    const platform = `linux/${process.arch === "arm64" ? "arm64" : "amd64"}`;
    const artifacts = await loadConsumerArtifacts(
      resolve(args[1]),
      join(parent, "extracted"),
      platform,
    );
    for (const record of Object.values(artifacts.images)) {
      await run("load-release-image", "docker", [
        "image",
        "load",
        "--input",
        join(resolve(args[1]), record.file),
      ]);
      const metadata = JSON.parse(
        await run("inspect-release-image", "docker", ["image", "inspect", record.imageId]),
      )[0];
      checkImageIdentity(metadata, record, artifacts.inventory);
    }
    // Every journey below generates with the packed generator and resolves
    // override metadata from the extracted archives, never the engine checkout.
    generatorBin = artifacts.generator;
    packageRoots = new Map(
      await Promise.all(
        artifacts.extracted.map(async (root) => [(await packageMetadata(root)).name, root]),
      ),
    );
    await verifySnapshots(parent);
    const project = join(parent, "consumer", "acceptance-site");
    await mkdir(dirname(project), { recursive: true });
    await run("packed-generate", "node", [artifacts.generator, "create", project]);
    const shipping = await captureSnapshot(project);
    if (
      JSON.parse(shipping.manifest).templateVersion !== artifacts.inventory.release.templateVersion
    )
      throw new Error("Consumer template version mismatch");
    await installPackedConsumer(project, artifacts.tarballs);
    // Exercise image transforms with the inventory's installed packages before
    // the Compose journey changes the generated project's environment.
    await starterJourney(project);
    const context = await prepareCompose(project, parent, artifacts);
    context.shipping = shipping;
    context.sdkTarball = basename(artifacts.tarballs.get("@lacecms/sdk"));
    const stableUpgrades = {};
    if (phase === "release" && artifacts.inventory.release.version === "1.1.0") {
      for (const kind of ["node", "cloudflare"]) {
        stableUpgrades[kind === "node" ? "node" : "cloudflareLocal"] = await stableUpgrade(
          parent,
          kind,
          {
            workspace,
            run,
            freePort,
            sanitize,
            secretValues,
            images: artifacts.images,
            generator: artifacts.generator,
            cli: join(project, "node_modules/@lacecms/cli/dist/bin.js"),
            installPackedConsumer: (dir) => installPackedConsumer(dir, artifacts.tarballs),
          },
        );
      }
    }
    const session = await nodeJourney(context);
    if (phase === "release-mcp") {
      await productionSmoke(context, session);
      await listSettingsNodeJourney(context, session);
      console.info(
        "Focused saved Node HTTPS/MCP acceptance passed; no full release receipt recorded",
      );
      return;
    }
    await securityJourney(context, session);
    await productionSmoke(context, session);
    await recoveryJourney(context, session);
    await persistenceJourney(context, session);
    await inspectShipping(context);
    await imageDeliveryJourney({
      ...session,
      project: context.project,
      proxyBase: `http://127.0.0.1:${context.httpPort}/`,
    });
    await nodeContractsMediaJourney({ ...session, project: context.project });
    await restorePublishedBaseline(session);
    const journeys = await feedbackJourneys(parent, context, session, artifacts.tarballs, {
      cli: join(project, "node_modules/@lacecms/cli/dist/bin.js"),
      generator: generatorBin,
      run,
      secretValues,
      workspace,
    });
    journeys.push(
      ...Object.keys(stableUpgrades).map((kind) => "stable-upgrade-and-restore-" + kind),
      "node-contracts-media",
      "consumer-security-probes",
      "gif-proxy-cache",
      "image-delivery-starter-image-variants-lightbox-links-warm-cache",
      "image-delivery-local-cloudflare-gif-validators",
      "published-template-upgrade",
    );
    journeys.push(...(await fieldTrialJourneys(parent, context, session, artifacts.tarballs)));
    await run(
      "packed-restore-rotation",
      "pnpm",
      [
        "exec",
        "vitest",
        "run",
        "--config",
        "vitest.verification.config.mjs",
        "--project",
        "operations",
      ],
      {
        env: { LACE_VERIFY_PACKED_ROOT: project },
      },
    );
    journeys.push("packed-platform-restore-rotation");
    journeys.push("list-settings-mcp-proxy", "cloudflare-list-settings-mcp-proxy");
    if (
      (await run("acceptance-harness-final-revision", "git", ["rev-parse", "HEAD"])).trim() !==
        harnessRevision ||
      (
        await run("acceptance-harness-final-clean", "git", [
          "status",
          "--porcelain",
          "--",
          "scripts",
          "packages/test-utils",
        ])
      ).trim()
    )
      throw new Error("Acceptance harness changed during the run; no success report recorded");
    pendingAcceptance = {
      directory: artifactDirectory,
      inventory: artifacts.inventory,
      result: {
        result: "passed",
        version: artifacts.inventory.release.version,
        templateVersion: artifacts.inventory.release.templateVersion,
        platform,
        source: artifacts.inventory.source,
        builds: context.buildEvidence,
        journeys,
        ...(Object.keys(stableUpgrades).length ? { stableUpgrades } : {}),
        packages: artifacts.inventory.packages,
        images: Object.values(artifacts.images),
      },
      harnessRevision,
    };
    return;
  }
  const tarballDirectory = join(parent, "tarballs");
  if (usePrebuilt) {
    verifyPrebuiltWorkspace(workspace, resolve(process.argv[4]));
    console.info("Acceptance: using the restored workspace build");
  } else {
    await run("build", "pnpm", ["build"]);
  }
  await verifySnapshots(parent);
  await run("mkdir-tarballs", "mkdir", ["-p", tarballDirectory]);
  const tarballs = await packConsumerGraph(tarballDirectory);
  if (phase === "backup-restore") {
    const { images } = await prepareCompose(parent, parent);
    composeProject = undefined;
    composeCwd = undefined;
    await backupComposeJourney(parent, {
      run,
      sanitize,
      managed: process.argv.includes("--managed"),
      images,
      workspace,
      freePort,
      waitApiReady,
      secretValues,
      generator: generatorBin,
      installPackedConsumer: (project) => installPackedConsumer(project, tarballs),
    });
    return;
  }
  if (phase === "draft-preview") {
    const sizes = await Promise.all(
      [...tarballs].map(async ([name, filename]) => [name, (await stat(filename)).size]),
    );
    console.info(`Packed Lace tarball bytes ${JSON.stringify(Object.fromEntries(sizes))}`);
    const project = join(parent, "preview-consumer");
    const deployments = join(parent, "preview-deployments");
    const measurements = join(parent, "preview-measurements");
    await mkdir(measurements);
    await run("generate-preview", process.execPath, [
      generatorBin,
      "create",
      project,
      "--cloudflare",
    ]);
    // Preview stages the Git tree and excludes .lace. Keep the fixture tarballs in source.
    await installPackedConsumer(project, tarballs, "vendor");
    await run("generate-preview-deployments", process.execPath, [
      generatorBin,
      "create",
      deployments,
      "--cloudflare",
    ]);
    await installPackedConsumer(deployments, tarballs, "vendor");
    const builder = process.env.LACE_ACCEPTANCE_BUILDER_IMAGE;
    const api = process.env.LACE_ACCEPTANCE_API_IMAGE;
    const image = builder ?? `lace-preview-acceptance-${randomUUID()}:local`;
    const apiImage = api ?? `lace-preview-api-${randomUUID()}:local`;
    try {
      if (!api)
        await run(
          "image-api",
          "docker",
          ["build", "-f", "apps/api/Dockerfile", "-t", apiImage, "."],
          {
            timeoutMs: 20 * 60_000,
          },
        );
      if (!builder)
        await run(
          "image-builder",
          "docker",
          ["build", "-f", "apps/builder/Dockerfile", "-t", image, "."],
          {
            timeoutMs: 20 * 60_000,
          },
        );
      await run(
        "packed-draft-preview",
        "pnpm",
        [
          "exec",
          "vitest",
          "run",
          "--config",
          "vitest.verification.config.mjs",
          "--project",
          "packed-draft-preview",
          "--project",
          "preview-deployments",
          "--project",
          "preview-node-development",
        ],
        {
          env: {
            LACE_VERIFY_PACKED_ROOT: project,
            LACE_VERIFY_PREVIEW_DEPLOYMENTS_ROOT: deployments,
            LACE_TEST_PREVIEW_API_IMAGE: apiImage,
            LACE_TEST_PREVIEW_BUILDER_IMAGE: image,
            LACE_TEST_PREVIEW_MEASUREMENTS: measurements,
          },
          timeoutMs: 20 * 60_000,
        },
      ).then((output) => console.info(sanitize(output)));
      for (const kind of ["node", "worker"]) {
        const result = await readFile(join(measurements, `${kind}.json`), "utf8");
        console.info(`Packed preview measurement ${result}`);
      }
    } finally {
      if (!api) spawnSync("docker", ["image", "rm", apiImage], { stdio: "ignore" });
      if (!builder) spawnSync("docker", ["image", "rm", image], { stdio: "ignore" });
    }
    return;
  }
  if (phase === "credentials") {
    const project = await credentialsJourney(parent, tarballs);
    await templateUpgradeJourney(parent, {
      cli: join(project, "node_modules/@lacecms/cli/dist/bin.js"),
      generator: generatorBin,
      run,
      secretValues,
      workspace,
    });
    return;
  }
  if (phase === "cloudflare") {
    await cloudflareConsumerJourney(parent, cloudflareOperations(tarballs));
    return;
  }
  if (phase === "builder-diagnostics") {
    await builderDiagnosticsJourney(parent, {
      existingJourney: () =>
        existingSiteJourney(parent, {
          generator: generatorBin,
          installPackedConsumer: (project) => installPackedConsumer(project, tarballs),
          run,
          secretValues,
          workspace,
        }),
      prepareCompose,
      compose,
      run,
      request,
      writeEnvironment,
      waitApiReady,
      secretValues,
      workspace,
    });
    return;
  }
  if (phase === "existing-site") {
    await existingSiteJourney(parent, {
      generator: generatorBin,
      installPackedConsumer: (project) => installPackedConsumer(project, tarballs),
      run,
      secretValues,
      workspace,
    });
    return;
  }
  const project = join(parent, "consumer", "acceptance-site");
  await run("mkdir-consumer", "mkdir", ["-p", dirname(project)]);
  await run("generate", "node", ["packages/create-lace/dist/bin.js", "create", project]);
  await installPackedConsumer(project, tarballs);
  console.info(`Packed consumer installed: ${tarballs.size} Lace tarballs; ${basename(project)}`);
  if (phase === "packages") {
    await environmentPreparation(project);
    return;
  }
  const upgradeOperations = {
    cli: join(project, "node_modules/@lacecms/cli/dist/bin.js"),
    generator: join(workspace, "packages/create-lace/dist/bin.js"),
    run,
    secretValues,
    workspace,
  };
  if (phase === "upgrade-cloudflare" || phase === "upgrade-node") {
    const kind = phase.slice("upgrade-".length);
    const context = kind === "node" ? await prepareCompose(project, parent) : undefined;
    const proof = await stableUpgrade(parent, kind, {
      ...upgradeOperations,
      freePort,
      sanitize,
      images: context && {
        api: { imageId: context.images.api },
        builder: { imageId: context.images.builder },
      },
      installPackedConsumer: (dir) => installPackedConsumer(dir, tarballs),
    });
    console.info(
      `Published 1.0.0 ${kind} upgrade and restore passed (${proof.migrationsApplied} migrations applied)`,
    );
    return;
  }
  if (phase === "upgrade") {
    await templateUpgradeJourney(parent, upgradeOperations);
    return;
  }
  if (phase === "starter") {
    await starterJourney(project);
    return;
  }
  const context = await prepareCompose(project, parent);
  context.sdkTarball = basename(tarballs.get("@lacecms/sdk"));
  const session = await nodeJourney(context);
  if (phase === "node") return;
  await productionSmoke(context, session);
  if (phase === "build-site") {
    await buildSiteJourney(context, session, {
      compose,
      request,
      run,
      waitBuild,
      writeEnvironment,
      secretValues,
      referenceRoot: workspace,
    });
    return;
  }
  if (phase === "publication-visibility") {
    await publicationVisibilityJourney(context, session, { request, run, secretValues });
    return;
  }
  if (phase === "field-trial") {
    // Iteration aid: only the existing-site consumer the field-trial journeys need.
    await existingSiteJourney(parent, {
      generator: generatorBin,
      installPackedConsumer: (target) => installPackedConsumer(target, tarballs),
      run,
      secretValues,
      workspace,
    });
    await fieldTrialJourneys(parent, context, session, tarballs);
    return;
  }
  await feedbackJourneys(parent, context, session, tarballs, upgradeOperations);
  await fieldTrialJourneys(parent, context, session, tarballs);
  console.info(
    "Feedback regression suite passed: development-guide-driven Node consumer, Compose release, Pages preview, publication visibility, existing-Astro consumer, Cloudflare consumer with Pages tracking, retained published-template upgrade, block order, weak ETags, builder source diagnostics and Cloudflare credentials",
  );
}

try {
  await main();
} catch (error) {
  console.error(sanitize(error instanceof Error ? error.message : error));
  if (composeProject && composeCwd) {
    try {
      for (const service of ["builder", "dispatcher", "api"]) {
        const logs = await compose(`${service}-logs`, [
          "logs",
          "--no-color",
          "--tail",
          "100",
          service,
        ]);
        console.error(`${service} diagnostics:\n${sanitize(logs).slice(-6000)}`);
      }
    } catch {
      /* Keep the original acceptance failure. */
    }
  }
  process.exitCode = 1;
} finally {
  if (composeProject && composeCwd) {
    try {
      await compose("compose-down", ["down", "--volumes", "--remove-orphans"], {
        timeoutMs: 3 * 60_000,
      });
    } catch (error) {
      console.error(sanitize(error instanceof Error ? error.message : error));
      process.exitCode = 1;
    }
  }
  if (process.env.LACE_ACCEPTANCE_KEEP_TEMP !== "1") {
    try {
      for (const path of temporaryPaths) await rm(path, { recursive: true, force: true });
    } catch (error) {
      console.error(sanitize(error.message));
      process.exitCode = 1;
    }
  } else {
    for (const path of temporaryPaths)
      console.info(`Acceptance files: ${relative(workspace, path)}`);
  }
}

try {
  if (!process.exitCode && pendingAcceptance) {
    const saved = await persistAcceptance(
      pendingAcceptance.directory,
      pendingAcceptance.inventory,
      pendingAcceptance.result,
      pendingAcceptance.harnessRevision,
      process.env.LACE_ACCEPTANCE_KEEP_TEMP !== "1",
    );
    console.info(JSON.stringify(saved, null, 2));
  }
} catch (error) {
  console.error(sanitize(error.message));
  process.exitCode = 1;
} finally {
  if (releaseLock) await releaseLock();
}
