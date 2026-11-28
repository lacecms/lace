import { mkdtemp, mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { nodeBackupCoordinator } from "@lacecms/platform-node";
import { checkBackupCoordinator } from "../../application/src/test-support/backup-coordinator.ts";
import { hostCoordinator } from "../dist/backup/runner-coordinator.js";
import { openRunnerJournal } from "../dist/backup/runner-journal.js";
import { openRunnerSocket } from "../dist/backup/runner-socket.js";

test("the private Node socket and durable coordinator satisfy the shared job contract", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lace-runner-socket-"));
  const socket = join(directory, "socket");
  const state = join(directory, "state");
  const signal = AbortSignal.timeout(10_000);
  await mkdir(state, { mode: 0o700 });
  await mkdir(socket, { mode: 0o700 });
  let journal = await openRunnerJournal(state);
  let coordinator = hostCoordinator(journal);
  let close = await openRunnerSocket(socket, coordinator);
  const endpoint = join(socket, "runner.sock");
  const client = nodeBackupCoordinator(endpoint);
  try {
    expect((await stat(endpoint)).mode & 0o777).toBe(0o600);
    await expect(openRunnerSocket(socket, coordinator)).rejects.toThrow();
    expect(
      await client.request({
        actorId: "admin",
        idempotencyKey: "bad",
        expectedLatestRunId: null,
        path: "/private",
      }),
    ).toMatchObject({ code: "BACKUP_UNAVAILABLE" });
    await checkBackupCoordinator({
      status: () => client.status(),
      request: (input) => client.request(input),
      heartbeat: (ready) => coordinator.heartbeat(ready, signal),
      transition: (id, generation, change) =>
        coordinator.transition({ id, generation }, change, signal),
      async reopen() {
        await close();
        journal.close();
        journal = await openRunnerJournal(state);
        coordinator = hostCoordinator(journal);
        close = await openRunnerSocket(socket, coordinator);
      },
    });
  } finally {
    await close();
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});
