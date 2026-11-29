import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateExistingSite } from "../site/existing.js";
import { siteRecord } from "../site/modes.js";
import type { SiteRecord, SiteSelection } from "../site/modes.js";
import { TEMPLATE_FILES, TEMPLATE_VERSION } from "../template/inventory.js";
import { renderForSite } from "../template/render.js";
import { errorMessage, GeneratorError } from "./error.js";
import { publishInPlace } from "./publication.js";
import { inspectTarget, sameTarget } from "./target.js";

const TEMPLATE_ROOT = fileURLToPath(new URL("../../templates/", import.meta.url));
const MANIFEST_PATH = ".lace/manifest.json";

export interface GenerateOptions {
  readonly target: string;
  readonly cloudflare?: boolean;
  /** Site mode; defaults to the starter. */
  readonly site?: SiteSelection;
  /** Used by tests to pause after staging and before final target validation. */
  readonly beforePublish?: () => Promise<void>;
}

export interface GeneratedProject {
  readonly path: string;
  readonly manifest: ProjectManifest;
  readonly readmePreserved: boolean;
  readonly cloudflare: boolean;
  readonly warning?: string;
}

export interface ProjectManifest {
  readonly schemaVersion: 1;
  readonly templateVersion: string;
  readonly site: SiteRecord;
  readonly files: Readonly<
    Record<
      string,
      { readonly owner: "user" } | { readonly owner: "managed"; readonly sha256: string }
    >
  >;
}

function packageName(target: string): string {
  const normalized = basename(target)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  if (normalized.length === 0) return "lace-site";
  return /^[a-z]/u.test(normalized) ? normalized : `lace-${normalized}`;
}

function renderTemplate(
  bytes: Buffer,
  file: (typeof TEMPLATE_FILES)[number],
  name: string,
  site: SiteSelection,
  cloudflare: boolean,
): Buffer {
  if (file.interpolateName !== true && file.render === undefined) return bytes;
  let text = bytes.toString("utf8");
  if (file.interpolateName === true) text = text.replaceAll("{{PROJECT_NAME}}", name);
  if (file.render !== undefined)
    text = renderForSite(text, file.path, file.render, site, cloudflare);
  return Buffer.from(text, "utf8");
}

/** Rejects invalid site selections before anything is written. */
async function resolveSite(target: string, site: SiteSelection): Promise<SiteSelection> {
  if (site.mode !== "existing") return site;
  try {
    return { mode: "existing", path: await validateExistingSite(target, site.path) };
  } catch (error) {
    throw new GeneratorError(errorMessage(error), { cause: error });
  }
}

async function cleanStage(stage: string): Promise<string | undefined> {
  try {
    await rm(stage, { recursive: true, force: true });
    return undefined;
  } catch (error) {
    return `Staging directory remains at ${stage}. Inspect it before removal. Cleanup error: ${errorMessage(error)}`;
  }
}

/** Stage the generated files beside the target before publishing them. */
export async function generateProject(options: GenerateOptions): Promise<GeneratedProject> {
  const target = resolve(options.target);
  const original = await inspectTarget(target);
  const site = await resolveSite(target, options.site ?? { mode: "starter" });
  const readmePreserved = original.entries.some(({ name }) => name === "README.md");
  const stage = await mkdtemp(join(dirname(target), `.${basename(target)}.lace-stage-`));
  const addedPaths: string[] = [];
  try {
    const stagedFiles: string[] = [];
    const files: Record<string, { owner: "user" } | { owner: "managed"; sha256: string }> = {};
    for (const file of TEMPLATE_FILES) {
      if (file.cloudflare && !options.cloudflare) continue;
      if (file.modes !== undefined && !file.modes.includes(site.mode)) continue;
      if (file.path === "README.md" && readmePreserved) {
        files[file.path] = { owner: "user" };
        continue;
      }
      const bytes = renderTemplate(
        await readFile(join(TEMPLATE_ROOT, file.path)),
        file,
        packageName(target),
        site,
        options.cloudflare === true,
      );
      const output = join(stage, file.path);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, bytes, { flag: "wx" });
      stagedFiles.push(file.path);
      if (file.metadata) continue;
      files[file.path] =
        file.owner === "managed"
          ? { owner: "managed", sha256: createHash("sha256").update(bytes).digest("hex") }
          : { owner: "user" };
    }
    const manifest: ProjectManifest = {
      schemaVersion: 1,
      templateVersion: TEMPLATE_VERSION,
      site: siteRecord(site),
      files: Object.fromEntries(
        Object.entries(files).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
      ),
    };
    await mkdir(join(stage, ".lace"), { recursive: true });
    await writeFile(join(stage, MANIFEST_PATH), `${JSON.stringify(manifest, null, 2)}\n`, {
      flag: "wx",
    });
    await options.beforePublish?.();

    if (!sameTarget(original, await inspectTarget(target))) {
      throw new GeneratorError(`Target changed while generation was in progress: ${target}`);
    }
    const result = {
      path: target,
      manifest,
      readmePreserved,
      cloudflare: options.cloudflare === true,
    };
    if (original.identity === undefined) {
      await rename(stage, target);
      return result;
    }

    await publishInPlace({
      target,
      identity: original.identity,
      stage,
      files: [...stagedFiles, MANIFEST_PATH],
      addedPaths,
    });
    const warning = await cleanStage(stage);
    return warning === undefined ? result : { ...result, warning };
  } catch (error) {
    const recovery =
      addedPaths.length === 0
        ? await cleanStage(stage)
        : [
            `Partial output at ${target}. Staging directory retained at ${stage}.`,
            "Paths added by this run (a file may be incomplete):",
            ...addedPaths.map((path) => `  - ${path}`),
            "Inspect these paths against the staging files and preserve any later edits. Move aside only the listed generated files and remove listed directories only when empty. Retry once the target contains only allowed entries.",
          ].join("\n");
    const message = `Generation failed: ${errorMessage(error)}`;
    throw new GeneratorError(recovery === undefined ? message : `${message}\n${recovery}`, {
      cause: error,
    });
  }
}
