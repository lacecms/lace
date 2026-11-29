import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { hostCoordinator } from "./runner-coordinator.js";
import { readRunnerConfig, type RunnerConfig } from "./runner-config.js";
import { openRunnerJournal } from "./runner-journal.js";
import { runNextBackup, type RunnerAdapter } from "./runner.js";
import { ManagedD1Export } from "./d1-export.js";
import { publishArchive, reserveArchive } from "./archive.js";
import { selectedRelease } from "./database.js";
import { sha256 } from "./payload.js";

const roots: string[] = [];
const signal = new AbortController().signal;
const claim = { id: "run", generation: "generation" };
const d1 = { accountId: "account", databaseId: "database" };

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "lace-managed-backup-")));
  roots.push(root);
  const stateDirectory = join(root, "state");
  const archiveDirectory = join(root, "archives");
  await mkdir(stateDirectory, { mode: 0o700 });
  await mkdir(archiveDirectory, { mode: 0o700 });
  const config: RunnerConfig = {
    target: "cloudflare-remote",
    stateDirectory,
    archiveDirectory,
    worker: "cms",
    origin: "https://cms.example.test",
    operatorEnv: join(root, "source.env"),
    runnerSecret: "a".repeat(43),
    workerReadToken: "worker-read-test",
    captureSeconds: 3,
    preflightSeconds: 3,
    drainSeconds: 3,
  };
  return { config, root };
}

test("enforces private configuration and exclusive ownership across runner instances", async () => {
  const { config, root } = await setup();
  const path = join(root, "config.json");
  await writeFile(path, JSON.stringify(config), { mode: 0o600 });
  expect(await readRunnerConfig(path, signal)).toEqual(config);
  await writeFile(path, JSON.stringify({ ...config, archiveDirectory: config.stateDirectory }));
  await expect(readRunnerConfig(path, signal)).rejects.toThrow("Backup operation");
  const journal = await openRunnerJournal(config.stateDirectory);
  try {
    journal.write("test", { run: "durable" });
    await expect(openRunnerJournal(config.stateDirectory)).rejects.toThrow("Backup operation");
  } finally {
    journal.close();
  }
  const reopened = await openRunnerJournal(config.stateDirectory);
  try {
    expect(reopened.read("test")).toEqual({ run: "durable" });
  } finally {
    reopened.close();
  }
});

test("preserves the failed attempt and needs positive settlement before recovery", async () => {
  const { config } = await setup();
  const journal = await openRunnerJournal(config.stateDirectory);
  try {
    const control = hostCoordinator(journal);
    await control.heartbeat(true, signal);
    const request = await control.request({
      actorId: "admin",
      idempotencyKey: "once",
      expectedLatestRunId: null,
    });
    expect(request.kind).toBe("accepted");
    if (request.kind !== "accepted") return;
    const settled = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const capture = vi.fn().mockRejectedValue(new Error("No verified output."));
    const adapter: RunnerAdapter = {
      control,
      available: async () => true,
      prepare: async () => {},
      capture,
      settled,
      resume: async () => true,
      close: async () => {},
    };
    expect(await runNextBackup(config, journal, adapter, signal)).toBe(false);
    expect(await control.status()).toMatchObject({
      canStart: false,
      latestRun: { phase: "failed", reason: "capture_failed", recoveryRequired: true },
    });
    expect(await runNextBackup(config, journal, adapter, signal)).toBe(true);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(await control.status()).toMatchObject({
      canStart: true,
      latestRun: { phase: "failed", reason: "capture_failed", recoveryRequired: false },
    });
  } finally {
    journal.close();
  }
});

test("a verified archive survives a failed service resume and the runner does not repeat capture", async () => {
  const { config } = await setup();
  const journal = await openRunnerJournal(config.stateDirectory);
  try {
    const control = hostCoordinator(journal);
    await control.heartbeat(true, signal);
    await control.request({
      actorId: "admin",
      idempotencyKey: "capture",
      expectedLatestRunId: null,
    });
    const date = "2026-11-26T12:00:00.000Z";
    const capture = vi.fn(async (_claim: unknown, output: string) => {
      await reserveArchive(output);
      await mkdir(join(output, "objects"), { mode: 0o700 });
      await writeFile(join(output, "database.sql"), "sql", { mode: 0o600 });
      return publishArchive(
        output,
        {
          formatVersion: 1,
          completed: true,
          consistency: "operator-quiesced",
          startedAt: date,
          completedAt: date,
          release: await selectedRelease(),
          source: {
            kind: "cloudflare-remote",
            database: {
              accountId: "1".repeat(32),
              databaseId: "11111111-1111-1111-1111-111111111111",
            },
            bucket: { accountId: "1".repeat(32), jurisdiction: "default", name: "test-media" },
          },
          ledger: [],
          catalog: { count: 0, sha256: sha256("catalog") },
          database: { file: "database.sql", size: 3, sha256: sha256("sql") },
          objects: [],
          totals: { bytes: 3, objects: 0 },
        },
        signal,
      );
    });
    const adapter: RunnerAdapter = {
      control,
      capture,
      available: async () => true,
      prepare: async () => {},
      settled: async () => true,
      resume: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true),
      close: async () => {},
    };
    expect(await runNextBackup(config, journal, adapter, signal)).toBe(false);
    expect(await control.status()).toMatchObject({
      latestRun: { phase: "failed", capturedAt: Date.parse(date), recoveryRequired: true },
    });
    expect(await runNextBackup(config, journal, adapter, signal)).toBe(true);
    expect(await control.status()).toMatchObject({
      latestRun: { phase: "succeeded", capturedAt: Date.parse(date) },
    });
    expect(capture).toHaveBeenCalledTimes(1);
  } finally {
    journal.close();
  }
});

test("recovers a known D1 export with its bookmark and preserves a lost initial acknowledgement", async () => {
  const { config, root } = await setup();
  const journal = await openRunnerJournal(config.stateDirectory);
  try {
    const initial = vi.fn<typeof fetch>().mockRejectedValue(new Error("connection lost"));
    const unknown = new ManagedD1Export(claim, d1, "test-token", journal, initial, 1);
    await expect(unknown.capture(join(root, "first.sql"), signal)).rejects.toThrow(
      "Backup operation",
    );
    expect(await unknown.settled(signal)).toBe(false);
    expect(initial).toHaveBeenCalledTimes(1);
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ success: true, result: { success: true, at_bookmark: "owned" } }),
      )
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce(Response.json({ success: true, result: { status: "error" } }));
    const second = { ...claim, id: "second" };
    await expect(
      new ManagedD1Export(second, d1, "test-token", journal, request, 1).capture(
        join(root, "second.sql"),
        signal,
      ),
    ).rejects.toThrow("Backup operation");
    expect(
      await new ManagedD1Export(second, d1, "test-token", journal, request, 1).settled(signal),
    ).toBe(true);
    expect(JSON.parse(String(request.mock.calls[2]?.[1]?.body))).toMatchObject({
      current_bookmark: "owned",
    });
  } finally {
    journal.close();
  }
});

test("records terminal export before the credential-free SQL download", async () => {
  const { config, root } = await setup();
  const journal = await openRunnerJournal(config.stateDirectory);
  try {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          result: {
            status: "complete",
            result: { signed_url: "https://export.example.test/db?signature=test" },
          },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const exportJob = new ManagedD1Export(claim, d1, "test-token", journal, request, 1);
    await expect(exportJob.capture(join(root, "failed.sql"), signal)).rejects.toThrow(
      "Backup operation",
    );
    expect(await exportJob.settled(signal)).toBe(true);
    expect(request.mock.calls[1]?.[1]).not.toHaveProperty("headers");
    const persisted = journal.read("d1-export:run:generation:account:database");
    expect(persisted).toEqual({ stage: "terminal", outcome: "complete" });
  } finally {
    journal.close();
  }
});
