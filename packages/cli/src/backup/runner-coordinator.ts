import { randomUUID } from "node:crypto";
import {
  admitBackup,
  initialBackupState,
  readBackupState,
  transitionBackup,
  type BackupCoordinator,
  type BackupState,
} from "@lacecms/application";
import type { RunnerControl } from "./runner.js";
import type { RunnerJournal } from "./runner-journal.js";

const stateKey = "coordinator";

export function hostCoordinator(journal: RunnerJournal): BackupCoordinator & RunnerControl {
  const read = () => journal.read<BackupState>(stateKey) ?? initialBackupState;
  return {
    async latest() {
      return read().latest;
    },
    async status() {
      return readBackupState(read(), Date.now());
    },
    async request(input) {
      const state = read();
      const { job, result } = admitBackup(state, input, Date.now(), randomUUID());
      if (job !== undefined) journal.write(stateKey, { ...state, latest: job });
      return result;
    },
    async heartbeat(ready) {
      journal.write(stateKey, { ...read(), readyUntil: ready ? Date.now() + 15_000 : 0 });
    },
    async transition(claim, change) {
      const state = read();
      if (state.latest === null) return false;
      const latest = transitionBackup(state.latest, claim.id, claim.generation, change, Date.now());
      if (latest === undefined) return false;
      journal.write(stateKey, { ...state, latest });
      return true;
    },
  };
}
