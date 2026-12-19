import { expect, test, vi } from "vitest";
import { createComposeRunner } from "./runner-compose.js";
import type { RunnerConfig } from "./runner-config.js";
import type { RunnerJournal } from "./runner-journal.js";
import { selectedRelease } from "./database.js";

const ids = {
  api: "a".repeat(64),
  dispatcher: "b".repeat(64),
  minio: "c".repeat(64),
  web: "d".repeat(64),
  capture: "e".repeat(64),
  replacement: "f".repeat(64),
  builder: "7".repeat(64),
  "publication-executor": "8".repeat(64),
  "preview-executor": "9".repeat(64),
};
const hash = "1".repeat(64);
const claim = { id: "run-1", generation: "generation" };
const signal = new AbortController().signal;
const config = {
  target: "node",
  project: "lace",
  composeFile: "/compose.yml",
  overlayFile: "/overlay.yml",
  environmentFile: "/config.env",
  socketDirectory: "/socket",
  stateDirectory: "/state",
  archiveDirectory: "/archives",
  preflightSeconds: 10,
  drainSeconds: 10,
  captureSeconds: 10,
} satisfies RunnerConfig;

async function fixture(withExecutors = false, dispatcherExit?: number) {
  const release = await selectedRelease();
  const state = new Map<string, unknown>();
  const journal: RunnerJournal = {
    read: <T>(key: string) => state.get(key) as T | undefined,
    write: (key, value) => {
      state.set(key, value);
    },
    close: () => {},
  };
  const running = new Map([
    [ids.api, true],
    [ids.dispatcher, dispatcherExit !== undefined],
    [ids.minio, true],
    [ids.web, true],
    ...(withExecutors
      ? ([
          [ids.builder, true],
          [ids["publication-executor"], true],
          [ids["preview-executor"], true],
        ] as const)
      : []),
  ]);
  const actions: string[] = [];
  let runningApi = ids.api;
  let interrupted = false;
  let exitCode = 0;
  const subprocess = vi.fn(async (_command: string, args: readonly string[]) => {
    if (args[0] === "compose") {
      if (args.includes("--format") && args.includes("config"))
        return JSON.stringify({
          name: "lace",
          services: {
            api: { image: "lace-api" },
            minio: {},
            web: {},
            dispatcher: {},
            ...(withExecutors && {
              builder: {},
              "publication-executor": {},
              "preview-executor": {},
            }),
          },
        });
      if (args.includes("--hash")) return args.at(-1) + " " + hash;
      if (args.includes("ps")) return [...running.keys()].join("\n");
      if (args.includes("run")) {
        actions.push("capture");
        expect(running.get(ids.api)).toBe(false);
        expect(running.get(ids.dispatcher)).toBe(false);
        running.set(ids.capture, interrupted);
        if (interrupted) throw new Error("Capture client disconnected");
        return JSON.stringify({
          code: "BACKUP_CREATED",
          ok: true,
          data: { directory: "/backup/run-1", backup: hash },
        });
      }
    }
    if (args[0] === "image") return "sha256:" + hash;
    if (args[0] === "ps") return running.has(ids.capture) ? ids.capture : "";
    const id = args.at(-1)!;
    const service =
      id === runningApi || id === ids.capture
        ? "api"
        : Object.entries(ids).find(([, value]) => value === id)?.[0];
    if (args[0] === "inspect")
      return JSON.stringify({
        Id: id,
        Name: id === ids.capture ? "/lace-backup-run-1" : "/lace-" + service,
        Image: "sha256:" + hash,
        State: {
          Running: running.get(id),
          ExitCode: id === ids.api ? exitCode : id === ids.dispatcher ? (dispatcherExit ?? 0) : 0,
          OOMKilled: false,
          Health: { Status: "healthy" },
        },
        Config: {
          Image: "lace-api",
          Labels: {
            "com.docker.compose.project": "lace",
            "com.docker.compose.service": service,
            "com.docker.compose.oneoff": id === ids.capture ? "True" : "False",
            "com.docker.compose.config-hash": hash,
            "org.opencontainers.image.version": release,
          },
        },
        Mounts: [
          { Source: "/database", Destination: "/data", RW: true },
          { Source: "/socket", Destination: "/run/lace-backup", RW: false },
        ],
      });
    if (args[0] === "stop" || args[0] === "start") {
      actions.push(args[0] + ":" + service);
      running.set(id, args[0] === "start");
      return "";
    }
    if (args[0] === "rm") {
      running.delete(id);
      return "";
    }
    throw new Error("Unexpected Docker command");
  });
  return {
    build: () => createComposeRunner(config, journal, subprocess, async () => async () => {}),
    actions,
    forceStop() {
      exitCode = 137;
    },
    replaceApi() {
      running.delete(ids.api);
      runningApi = ids.replacement;
      running.set(runningApi, false);
    },
    interrupt() {
      interrupted = true;
    },
    complete() {
      running.set(ids.capture, false);
    },
  };
}

test("Compose capture waits for clean exit, resumes only selected writers and rejects changed identities", async () => {
  const ops = await fixture();
  const adapter = await ops.build();
  expect(await adapter.available(signal)).toBe(true);
  await adapter.prepare(claim, signal);
  ops.replaceApi();
  await expect(adapter.capture(claim, "/archives/run-1", signal)).rejects.toThrow();
  expect(ops.actions).toEqual(["stop:api"]);
});

test("forced shutdown refuses capture and the previously stopped dispatcher is not started", async () => {
  const ops = await fixture();
  const adapter = await ops.build();
  ops.forceStop();
  await expect(adapter.prepare(claim, signal)).rejects.toThrow();
  await expect(adapter.capture(claim, "/archives/run-1", signal)).rejects.toThrow();
  expect(await adapter.resume(claim, signal, false)).toBe(true);
  expect(ops.actions).toEqual(["stop:api", "start:api"]);
});

test("a restarted runner keeps writers stopped until the recorded capture container has exited", async () => {
  const ops = await fixture();
  let adapter = await ops.build();
  await adapter.prepare(claim, signal);
  ops.interrupt();
  await expect(adapter.capture(claim, "/archives/run-1", signal)).rejects.toThrow();
  adapter = await ops.build();
  expect(await adapter.settled(claim, signal)).toBe(false);
  expect(await adapter.resume(claim, signal, true)).toBe(false);
  ops.complete();
  expect(await adapter.settled(claim, signal)).toBe(true);
  expect(await adapter.resume(claim, signal, false)).toBe(true);
  expect(ops.actions).toEqual(["stop:api", "capture", "start:api"]);
});

test("backup stops both executor roles before capture and restarts them before the coordinator", async () => {
  const ops = await fixture(true);
  const adapter = await ops.build();
  expect(await adapter.available(signal)).toBe(true);
  await adapter.prepare(claim, signal);
  await adapter.capture(claim, "/archives/run-1", signal);
  expect(await adapter.resume(claim, signal, false)).toBe(true);
  expect(ops.actions).toEqual([
    "stop:builder",
    "stop:publication-executor",
    "stop:preview-executor",
    "stop:api",
    "capture",
    "start:api",
    "start:preview-executor",
    "start:publication-executor",
    "start:builder",
  ]);
});

test.each([0, 1, 137])(
  "capture requires graceful dispatcher settlement (exit %i)",
  async (code) => {
    const ops = await fixture(false, code);
    const adapter = await ops.build();
    expect(await adapter.available(signal)).toBe(true);
    if (code === 0) {
      await adapter.prepare(claim, signal);
      await adapter.capture(claim, "/archives/run-1", signal);
      expect(ops.actions).toEqual(["stop:dispatcher", "stop:api", "capture"]);
    } else {
      await expect(adapter.prepare(claim, signal)).rejects.toThrow();
      await expect(adapter.capture(claim, "/archives/run-1", signal)).rejects.toThrow();
      expect(ops.actions).not.toContain("capture");
    }
  },
);
