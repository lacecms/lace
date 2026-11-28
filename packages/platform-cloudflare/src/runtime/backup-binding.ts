import type { BackupCoordinator } from "@lacecms/application";
import {
  backupRunnerPath,
  parseWorkerBackupCommand,
  type BackupCoordinatorCommand,
} from "@lacecms/server";
import { engineVersion } from "./release-version.js";
import type { CloudflareWorkerEnv } from "./settings.js";

interface Stub {
  fetch(request: Request): Promise<Response>;
}

interface Namespace {
  idFromName(name: string): unknown;
  get(id: unknown): Stub;
}

export function backupUnavailable(): Response {
  return Response.json(
    { error: { code: "BACKUP_UNAVAILABLE", message: "The CMS is temporarily unavailable." } },
    { status: 503, headers: { "cache-control": "no-store", "retry-after": "5" } },
  );
}

async function equalSecret(expected: string, offered: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all(
    [expected, offered].map(
      async (value) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))),
    ),
  );
  let difference = 0;
  for (let i = 0; i < a!.length; i += 1) difference |= a![i]! ^ b![i]!;
  return difference === 0;
}

async function controlInput(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Empty control request.");
  const decoder = new TextDecoder();
  let value = "";
  let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return JSON.parse(value + decoder.decode()) as unknown;
      bytes += next.value.byteLength;
      if (bytes > 4_096) throw new Error("Invalid control request.");
      value += decoder.decode(next.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export class WorkerBackupBinding {
  public constructor(
    private readonly namespace: Namespace,
    private readonly origin: string,
    private readonly secret: string,
    private readonly version: string,
  ) {}

  public async call<Result>(action: BackupCoordinatorCommand): Promise<Result> {
    const response = await this.namespace.get(this.namespace.idFromName(this.origin)).fetch(
      new Request("https://backup-coordinator.internal/", {
        method: "POST",
        body: JSON.stringify(action),
      }),
    );
    if (!response.ok) throw new Error("Backup coordinator is unavailable.");
    return (await response.json()) as Result;
  }

  public publicCoordinator(): BackupCoordinator {
    return {
      status: async () => {
        try {
          return await this.call<Awaited<ReturnType<BackupCoordinator["status"]>>>({
            kind: "status",
          });
        } catch {
          return { availability: "unavailable", canStart: false, latestRun: null };
        }
      },
      request: async (request) => {
        try {
          return await this.call<Awaited<ReturnType<BackupCoordinator["request"]>>>({
            kind: "request",
            request,
          });
        } catch {
          return { kind: "rejected", code: "BACKUP_UNAVAILABLE" };
        }
      },
    };
  }

  public async control(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const auth = request.headers.get("authorization") ?? "";
    if (
      request.method !== "POST" ||
      url.origin !== this.origin ||
      url.pathname !== backupRunnerPath ||
      url.search ||
      !/^Bearer [A-Za-z0-9_-]{43,128}$/u.test(auth) ||
      !(await equalSecret(this.secret, auth.slice(7)))
    )
      return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    try {
      const parsed = parseWorkerBackupCommand(await controlInput(request));
      if (!parsed)
        return new Response(null, { status: 400, headers: { "cache-control": "no-store" } });
      const result = await this.call(parsed);
      return Response.json(
        { release: engineVersion, version: this.version, result },
        { headers: { "cache-control": "no-store" } },
      );
    } catch {
      return backupUnavailable();
    }
  }
}

/** Undefined means disabled. Null means enabled without a complete, secure binding. */
export function workerBackup(env: CloudflareWorkerEnv): WorkerBackupBinding | null | undefined {
  if (env.LACE_BACKUP_ENABLED === undefined || env.LACE_BACKUP_ENABLED === "false")
    return undefined;
  const origin =
    typeof env.LACE_PUBLIC_BASE_URL === "string" ? URL.parse(env.LACE_PUBLIC_BASE_URL) : null;
  const secret = env.LACE_BACKUP_RUNNER_SECRET;
  const binding = env.BACKUP_COORDINATOR as Partial<Namespace> | undefined;
  const metadata = env.CF_VERSION_METADATA as { id?: unknown } | undefined;
  if (
    env.LACE_BACKUP_ENABLED !== "true" ||
    origin?.protocol !== "https:" ||
    typeof secret !== "string" ||
    !/^[A-Za-z0-9_-]{43,128}$/u.test(secret) ||
    typeof binding?.get !== "function" ||
    typeof binding.idFromName !== "function" ||
    typeof metadata?.id !== "string" ||
    metadata.id.length === 0
  )
    return null;
  return new WorkerBackupBinding(binding as Namespace, origin.origin, secret, metadata.id);
}
