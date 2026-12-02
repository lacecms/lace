import { randomUUID } from "node:crypto";
import { readlink, mkdir, rm, symlink } from "node:fs/promises";
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { readExecutionStatus, validJobId, type ExecuteBuild, type ExecutorRole } from "./job.js";
import { copyBuildTree } from "./result-tree.js";

export const exchangeRoot = (role: ExecutorRole) => `/run/lace-${role}`;
export const exchangeSocket = (root: string) => join(root, "executor.sock");
export const pendingPath = (root: string) => join(root, "pending");

export async function pendingJob(root: string): Promise<string | undefined> {
  try {
    const id = await readlink(pendingPath(root));
    if (!validJobId(id)) throw new Error("Invalid pending builder job.");
    return id;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

function call(
  root: string,
  path: string,
  signal: AbortSignal,
  body?: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const client = request(
      {
        socketPath: exchangeSocket(root),
        path,
        method: body === undefined ? "GET" : "POST",
        agent: false,
        signal,
      },
      (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("error", reject);
        response.on("data", (chunk: string) => {
          data += chunk;
          if (data.length > 1024) response.destroy(new Error("Invalid executor response."));
        });
        response.once("end", () => resolve({ status: response.statusCode ?? 0, body: data }));
      },
    );
    client.once("error", reject);
    client.end(body);
  });
}

async function confirmIdle(root: string, wait: boolean): Promise<boolean> {
  const deadline = Date.now() + (wait ? 7_000 : 0);
  do {
    const response = await call(root, "/idle", AbortSignal.timeout(1_000)).catch(() => undefined);
    if (response?.status === 204) return true;
    if (response?.status !== 409 || !wait) return false;
    await delay(50);
  } while (Date.now() < deadline);
  return false;
}

/** The pending marker survives coordinator replacement and blocks either role until fenced. */
export class BuildExchange {
  public constructor(private readonly roots: Readonly<Partial<Record<ExecutorRole, string>>>) {}

  private async recover(): Promise<void> {
    for (const root of Object.values(this.roots)) {
      const id = await pendingJob(root);
      if (id === undefined) continue;
      if (!(await confirmIdle(root, true))) throw new Error("Executor work may still be active.");
      await rm(join(root, id), { recursive: true, force: true });
      await rm(pendingPath(root));
    }
  }

  public async ready(role: ExecutorRole): Promise<void> {
    const root = this.roots[role];
    if (!root || (await call(root, "/ready", AbortSignal.timeout(2_000))).status !== 204)
      throw new Error("Executor unavailable.");
  }

  public async confirmStopped(role: ExecutorRole): Promise<void> {
    const root = this.roots[role];
    if (root && (await pendingJob(root)) !== undefined && !(await confirmIdle(root, true)))
      throw new Error("Executor work may still be active.");
  }

  public readonly execute: ExecuteBuild = async (job, destination, signal) => {
    await this.recover();
    await this.ready(job.role);
    const root = this.roots[job.role];
    if (!root) throw new Error("Executor unavailable.");
    const id = randomUUID().replaceAll("-", "");
    const directory = join(root, id);
    let fenced = true;
    // readlink observes either the entire job ID or no marker, even after SIGKILL.
    await symlink(id, pendingPath(root));
    try {
      await mkdir(directory, { mode: 0o770 });
      await copyBuildTree(job.project, join(directory, "project"), signal);
      if (job.role === "preview") await copyBuildTree(job.input, join(directory, "input"), signal);
      signal.throwIfAborted();
      fenced = false;
      const response = await call(
        root,
        `/run/${id}`,
        signal,
        JSON.stringify({
          role: job.role,
          siteDirectory: job.siteDirectory,
          outputDirectory: job.outputDirectory,
          ...(job.role === "publication" && { targetVersion: job.targetVersion }),
        }),
      );
      if (response.status !== 200) throw new Error("Executor unavailable.");
      const status = readExecutionStatus(JSON.parse(response.body), job.role, id);
      fenced = true;
      if (status === "succeeded") {
        await copyBuildTree(join(directory, "result"), destination, signal, {
          result: true,
        });
      }
      return status;
    } finally {
      if (fenced || (await confirmIdle(root, true))) {
        await rm(directory, { recursive: true, force: true });
        await rm(pendingPath(root));
      }
    }
  };
}
