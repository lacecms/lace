import { AsyncLocalStorage } from "node:async_hooks";
import type { CloudflareWorkerEnv } from "./settings.js";
import { backupUnavailable, type WorkerBackupBinding } from "./backup-binding.js";

class PermitActivity {
  private readonly tasks = new Set<Promise<unknown>>();
  public uncertain = false;

  public track(task: Promise<unknown>): void {
    this.tasks.add(task);
    void task.then(
      () => this.tasks.delete(task),
      () => this.tasks.delete(task),
    );
  }

  public async settle(): Promise<void> {
    while (this.tasks.size > 0) await Promise.allSettled(this.tasks);
  }

  public stream(response: Response): Response {
    if (response.body === null) return response;
    const reader = response.body.getReader();
    const done = Promise.withResolvers<void>();
    this.track(done.promise);
    const body = new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        try {
          const part = await reader.read();
          if (part.done) {
            controller.close();
            done.resolve();
          } else {
            controller.enqueue(part.value);
          }
        } catch (error) {
          this.uncertain = true;
          done.resolve();
          controller.error(error);
        }
      },
      cancel: async (reason) => {
        this.uncertain = true;
        try {
          await reader.cancel(reason);
        } finally {
          done.resolve();
        }
      },
    });
    return new Response(body, response);
  }
}

const active = new AsyncLocalStorage<PermitActivity>();
const nativeStatements = new WeakMap<object, object>();

/** Preserve native binding receivers and retain a permit for an uncertain write failure. */
function trackedBinding(target: object, mode: "d1" | "r2" | "statement"): object {
  const tracked = new Proxy(target, {
    get(binding, key) {
      const value: unknown = Reflect.get(binding, key, binding);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const statements: unknown = args[0];
        const parameters =
          mode === "d1" && key === "batch" && Array.isArray(statements)
            ? [statements.map((statement: object) => nativeStatements.get(statement) ?? statement)]
            : args;
        const result: unknown = Reflect.apply(value, binding, parameters);
        if ((mode === "d1" && key === "prepare") || (mode === "statement" && key === "bind"))
          return trackedBinding(result as object, "statement");
        const writes =
          mode === "r2"
            ? key === "put" || key === "delete"
            : mode === "d1"
              ? key === "batch" || key === "exec"
              : key === "run" || key === "all" || key === "first" || key === "raw";
        const activity = active.getStore();
        if (writes && activity && result instanceof Promise) {
          const settled = result.catch((error: unknown) => {
            activity.uncertain = true;
            throw error;
          });
          activity.track(settled);
          return settled;
        }
        return result;
      };
    },
  });
  if (mode === "statement") nativeStatements.set(tracked, target);
  return tracked;
}

export function trackBackupBindings(env: CloudflareWorkerEnv): CloudflareWorkerEnv {
  const bindings = ["DB", "MEDIA", "PREVIEW"] as const;
  return Object.fromEntries(
    Object.entries(env).map(([key, value]: [string, unknown]) =>
      bindings.some((binding) => binding === key) && typeof value === "object" && value !== null
        ? [key, trackedBinding(value, key === "DB" ? "d1" : "r2")]
        : [key, value],
    ),
  );
}

async function acquire(coordinator: WorkerBackupBinding): Promise<string | undefined> {
  const id = crypto.randomUUID();
  try {
    return (await coordinator.call<boolean>({ kind: "admit", id })) ? id : undefined;
  } catch {
    return undefined;
  }
}

async function release(coordinator: WorkerBackupBinding, id: string, activity: PermitActivity) {
  await activity.settle();
  if (!activity.uncertain) await coordinator.call({ kind: "release", id }).catch(() => undefined);
}

export async function withBackupRequest(
  coordinator: WorkerBackupBinding,
  defer: (task: Promise<unknown>) => void,
  execute: (defer: (task: Promise<unknown>) => void) => Promise<Response>,
): Promise<Response> {
  const id = await acquire(coordinator);
  if (id === undefined) return backupUnavailable();
  const activity = new PermitActivity();
  try {
    const response = await active.run(activity, () =>
      execute((task) => {
        activity.track(task);
        defer(task);
      }),
    );
    return active.run(activity, () => activity.stream(response));
  } finally {
    defer(release(coordinator, id, activity));
  }
}

export async function withBackupSchedule(
  coordinator: WorkerBackupBinding,
  execute: () => Promise<void>,
) {
  const id = await acquire(coordinator);
  if (id === undefined) return false;
  const activity = new PermitActivity();
  try {
    await active.run(activity, execute);
    return true;
  } finally {
    await release(coordinator, id, activity);
  }
}
