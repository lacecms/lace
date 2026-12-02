import { normalizeBuildFailure, type SiteBuildFailureReason } from "./diagnostics.js";
import { randomUUID } from "node:crypto";
import type { ExecuteBuild } from "./job.js";
import { copyBuildTree } from "./result-tree.js";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, join, relative } from "node:path";

import { copySource, disjointRoots, SourceError, type SourceSelection } from "./source.js";

export interface BuildRequest {
  readonly buildId: string;
  readonly targetVersion: number;
}

export type BuildResult =
  | Readonly<{ readonly status: "succeeded" }>
  | Readonly<{
      readonly status: "failed";
      readonly reason: SiteBuildFailureReason;
      readonly path?: string;
    }>;

export interface BuilderSettings extends SourceSelection {
  readonly sourceRoot: string;
  readonly workRoot: string;
  readonly outputRoot: string;
  readonly apiBaseUrl: string;
  readonly buildToken: string;
  readonly execute: ExecuteBuild;
  readonly stop?: AbortSignal;
  /** Internal test seam; production reads the published export ETag. */
  readonly versionReader?: () => Promise<number>;
}

type Stage = "source_invalid" | "install_failed" | "build_failed" | "version_changed";

class StageError extends Error {
  public constructor(readonly stage: Stage) {
    super(stage);
  }
}

async function currentVersion(settings: BuilderSettings, signal: AbortSignal): Promise<number> {
  try {
    // A single-entry first page carries the version ETag without the export.
    const url = new URL("api/v1/public/build-export?limit=1", settings.apiBaseUrl);
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${settings.buildToken}` },
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    await response.body?.cancel();
    const etag = response.headers.get("etag");
    if (!response.ok || etag === null || !/^"(?:0|[1-9][0-9]*)"$/u.test(etag)) throw new Error();
    const version = Number(etag.slice(1, -1));
    if (!Number.isSafeInteger(version)) throw new Error();
    return version;
  } catch {
    throw new StageError("version_changed");
  }
}

async function pruneReleases(
  releasesRoot: string,
  currentName: string,
  previousName?: string,
): Promise<void> {
  const entries = await readdir(releasesRoot, { withFileTypes: true });
  const keep = new Set([currentName, previousName]);
  for (const entry of entries) {
    if (entry.isDirectory() && !keep.has(entry.name))
      await rm(join(releasesRoot, entry.name), { recursive: true, force: true });
  }
}

export class FixedCommandBuilder {
  public constructor(private readonly settings: BuilderSettings) {
    if (settings.buildToken.length === 0) throw new TypeError("Build token is required.");
    const api = new URL(settings.apiBaseUrl);
    if (!["http:", "https:"].includes(api.protocol) || !api.pathname.endsWith("/"))
      throw new TypeError("API base URL must be an HTTP URL ending in /.");
  }

  public async build(request: BuildRequest): Promise<BuildResult> {
    const { sourceRoot, workRoot, outputRoot } = this.settings;
    let workDirectory: string | undefined;
    let releaseDirectory: string | undefined;
    const watchdog = AbortSignal.timeout(20 * 60_000);
    const signal = this.settings.stop ? AbortSignal.any([watchdog, this.settings.stop]) : watchdog;
    try {
      if (!disjointRoots([sourceRoot, workRoot, outputRoot]))
        throw new StageError("source_invalid");
      await mkdir(workRoot, { recursive: true });
      const releasesRoot = join(outputRoot, "releases");
      await mkdir(releasesRoot, { recursive: true });
      workDirectory = await mkdtemp(join(workRoot, "build-"));
      const project = join(workDirectory, "project");
      try {
        await copySource(sourceRoot, project, this.settings);
      } catch (error) {
        if (error instanceof SourceError) throw error;
        throw new StageError("source_invalid");
      }
      if (
        (await (this.settings.versionReader?.() ?? currentVersion(this.settings, signal))) !==
        request.targetVersion
      )
        throw new StageError("version_changed");
      const siteOutput = join(workDirectory, "result");
      const status = await this.settings.execute(
        {
          role: "publication",
          project,
          siteDirectory: this.settings.siteDirectory,
          outputDirectory: this.settings.outputDirectory,
          targetVersion: request.targetVersion,
        },
        siteOutput,
        signal,
      );
      if (status !== "succeeded")
        throw new StageError(
          status === "preview_configuration_unavailable" ? "build_failed" : status,
        );
      if (!(await lstat(join(siteOutput, "index.html"))).isFile())
        throw new StageError("build_failed");
      if (
        (await (this.settings.versionReader?.() ?? currentVersion(this.settings, signal))) !==
        request.targetVersion
      )
        throw new StageError("version_changed");
      releaseDirectory = join(releasesRoot, `release-${randomUUID()}`);
      await copyBuildTree(siteOutput, releaseDirectory, signal, {
        result: true,
        forbiddenText: this.settings.buildToken,
      });
      await writeFile(
        join(releaseDirectory, ".lace-release.json"),
        JSON.stringify({ version: request.targetVersion }),
      );
      if (
        (await (this.settings.versionReader?.() ?? currentVersion(this.settings, signal))) !==
        request.targetVersion
      )
        throw new StageError("version_changed");
      let previousName: string | undefined;
      try {
        const oldTarget = await readlink(join(outputRoot, "current"));
        if (/^releases\/release-[A-Za-z0-9-]+$/u.test(oldTarget))
          previousName = basename(oldTarget);
      } catch {
        /* no active release yet */
      }
      const link = join(outputRoot, `.current-${randomUUID()}`);
      await symlink(relative(outputRoot, releaseDirectory), link);
      try {
        signal.throwIfAborted();
        await rename(link, join(outputRoot, "current"));
      } catch (error) {
        await rm(link, { force: true });
        throw error;
      }
      const currentName = basename(releaseDirectory);
      releaseDirectory = undefined;
      try {
        await pruneReleases(releasesRoot, currentName, previousName);
      } catch {
        /* successful release remains active */
      }
      return { status: "succeeded" };
    } catch (error) {
      return {
        status: "failed",
        ...normalizeBuildFailure(
          error instanceof SourceError
            ? error.reason
            : error instanceof StageError
              ? error.stage
              : "build_failed",
          error instanceof SourceError ? error.path : undefined,
        ),
      };
    } finally {
      if (workDirectory !== undefined) {
        try {
          await rm(workDirectory, { recursive: true, force: true });
        } catch {
          /* scratch cleanup can retry later */
        }
      }
      if (releaseDirectory !== undefined) {
        try {
          await rm(releaseDirectory, { recursive: true, force: true });
        } catch {
          /* unpublished release stays unserved */
        }
      }
    }
  }
}
