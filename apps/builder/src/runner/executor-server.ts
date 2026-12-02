import { createServer, type IncomingMessage } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { chown, lstat, mkdir, mkdtemp, readdir, rm, unlink } from "node:fs/promises";
import { join, posix } from "node:path";
import { dropAstroCache } from "./cache.js";
import { exchangeSocket, pendingJob } from "./exchange.js";
import { validJobId, type ExecutionStatus, type ExecutorRole } from "./job.js";
import { copyBuildFile, copyBuildTree, regularDirectory } from "./result-tree.js";
import { validDirectory } from "./source.js";

type JobSettings = {
  readonly siteDirectory: string;
  readonly outputDirectory: string;
  readonly targetVersion?: number;
};

async function readJob(request: IncomingMessage, expected: ExecutorRole): Promise<JobSettings> {
  let body = "";
  for await (const chunk of request) {
    body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    if (body.length > 4096) throw new Error("Invalid job settings.");
  }
  const { role, siteDirectory, outputDirectory, targetVersion } = JSON.parse(body);
  if (
    role !== expected ||
    typeof siteDirectory !== "string" ||
    !validDirectory(siteDirectory, true) ||
    typeof outputDirectory !== "string" ||
    !validDirectory(outputDirectory) ||
    (role === "publication" &&
      (typeof targetVersion !== "number" ||
        !Number.isSafeInteger(targetVersion) ||
        targetVersion < 0)) ||
    (role === "preview" && targetVersion !== undefined)
  )
    throw new Error("Invalid job settings.");
  return { siteDirectory, outputDirectory, targetVersion };
}

async function clearTemporaryFiles(): Promise<void> {
  for (const name of await readdir("/tmp"))
    await rm(join("/tmp", name), { recursive: true, force: true });
}

export async function serveExecutor(
  role: ExecutorRole,
  enabled: boolean,
  root: string,
  workRoot: string,
  run: (settings: JobSettings, work: string, signal: AbortSignal) => Promise<ExecutionStatus>,
) {
  await clearTemporaryFiles();
  let busy = false;
  const server = createServer(async (request, response) => {
    if (request.method === "GET" && (request.url === "/idle" || request.url === "/ready")) {
      // Disabled executors can confirm that no old work remains.
      response.writeHead(busy ? 409 : !enabled && request.url === "/ready" ? 404 : 204).end();
      return;
    }
    const id = request.url?.startsWith("/run/") ? request.url.slice(5) : "";
    if (!enabled || request.method !== "POST" || !validJobId(id)) {
      response.writeHead(404).end();
      return;
    }
    if (busy) {
      response.writeHead(409).end();
      return;
    }
    busy = true;
    const abort = new AbortController();
    response.once("close", () => abort.abort());
    const signal = abort.signal;
    let work: string | undefined;
    let status: ExecutionStatus = "build_failed";
    try {
      if (id !== (await pendingJob(root))) throw new Error("Job is not pending.");
      const settings = await readJob(request, role);
      signal.throwIfAborted();
      const session = await regularDirectory(root, id);
      work = await mkdtemp(join(workRoot, "job-"));
      await copyBuildTree(join(session, "project"), join(work, "project"), signal, {
        group: 1000,
      });
      if (role === "preview")
        await copyBuildTree(join(session, "input"), join(work, "input"), signal, {
          group: 1000,
        });
      await chown(work, 1000, 1000);
      status = await run(settings, work, signal);
      if (status === "succeeded") {
        // The guard has already reaped every process that could modify this workspace.
        const result = join(session, "result");
        if (role === "publication") {
          try {
            const output = await regularDirectory(
              work,
              posix.join("project", settings.siteDirectory, settings.outputDirectory),
            );
            if (!(await lstat(join(output, "index.html"))).isFile()) throw new Error();
            await copyBuildTree(output, result, signal, { result: true, group: 2000 });
          } catch (error) {
            if (process.env.LACE_EXECUTOR_CACHE) await dropAstroCache("/cache");
            throw error;
          }
        } else {
          const input = await regularDirectory(work, "input");
          const report = join(input, "render-report.json");
          const stat = await lstat(report).catch(() => undefined);
          if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024) {
            status = "preview_configuration_unavailable";
          } else {
            const render = await regularDirectory(input, "render");
            await mkdir(result);
            await chown(result, 1000, 2000);
            await copyBuildTree(render, join(result, "render"), signal, {
              result: true,
              group: 2000,
            });
            await copyBuildFile(report, join(result, "render-report.json"), signal);
          }
        }
      }
    } catch {
      status = "build_failed";
    } finally {
      if (work) {
        // A new job must not be able to read an old job's staged inputs.
        try {
          await rm(work, { recursive: true, force: true });
          await clearTemporaryFiles();
        } catch {
          process.exit(1);
        }
      }
      busy = false;
    }
    if (!response.destroyed) response.writeHead(200).end(JSON.stringify({ role, id, status }));
  });
  const socket = exchangeSocket(root);
  await unlink(socket).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  // Restrict access from first bind, including the instant before chmod could run.
  process.umask(0o007);
  server.listen(socket);
  const stop = async () => {
    server.close();
    server.closeAllConnections();
    while (busy) await delay(50);
    process.exit(0);
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
}
