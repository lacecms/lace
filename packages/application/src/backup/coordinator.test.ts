import { test } from "vitest";
import { checkBackupCoordinator } from "../test-support/backup-coordinator.js";
import {
  admitBackup,
  initialBackupState,
  readBackupState,
  transitionBackup,
  type BackupState,
} from "./coordinator.js";

test("backup admission and recovery satisfy the coordinator contract", async () => {
  let state = initialBackupState;
  let next = 0;
  await checkBackupCoordinator({
    async status() {
      return readBackupState(state, 10_000);
    },
    async heartbeat(ready) {
      state = { ...state, readyUntil: ready ? 15_000 : 0 };
    },
    async reopen() {
      state = JSON.parse(JSON.stringify(state)) as BackupState;
    },
    async request(input) {
      const { job, result } = admitBackup(state, input, 10_000, `run-${++next}`);
      if (job) state = { ...state, latest: job };
      return result;
    },
    async transition(id, owner, change) {
      const job = state.latest && transitionBackup(state.latest, id, owner, change, 10_000);
      if (!job) return false;
      state = { ...state, latest: job };
      return true;
    },
  });
});
