import {
  admitBackup,
  initialBackupState,
  readBackupState,
  transitionBackup,
  type BackupState,
} from "@lacecms/application";
import { parseBackupCoordinatorCommand, type BackupCoordinatorCommand } from "@lacecms/server";

interface Sql {
  exec(query: string, ...args: (string | number)[]): { toArray(): { value: string }[] };
}

interface DurableState {
  readonly storage: { sql: Sql; transactionSync<T>(callback: () => T): T };
}

interface Fence {
  readonly id: string;
  readonly generation: string;
  readonly closed: boolean;
  readonly epoch: number;
}

interface State extends BackupState {
  readonly fence?: Fence;
}

/** One SQLite Durable Object per installation. The HTTP binding is internal to the Worker. */
export class LaceBackupCoordinator {
  public constructor(private readonly state: DurableState) {
    const sql = state.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS permits (id TEXT PRIMARY KEY, epoch INTEGER NOT NULL)");
  }

  public async fetch(request: Request): Promise<Response> {
    const input = parseBackupCoordinatorCommand(await request.json());
    if (input === undefined) return new Response(null, { status: 400 });
    const output = this.state.storage.transactionSync(() => this.dispatch(input));
    return Response.json(output);
  }

  private dispatch(action: BackupCoordinatorCommand): unknown {
    const sql = this.state.storage.sql;
    const raw = sql.exec("SELECT value FROM state WHERE id = 1").toArray()[0]?.value;
    const state = raw === undefined ? (initialBackupState as State) : (JSON.parse(raw) as State);
    const write = (next: State) =>
      sql.exec(
        "INSERT INTO state (id, value) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
        JSON.stringify(next),
      );
    const permits = () => sql.exec("SELECT id AS value FROM permits LIMIT 1").toArray().length > 0;
    const now = Date.now();
    switch (action.kind) {
      case "latest":
        return state.latest;
      case "heartbeat":
        write({ ...state, readyUntil: action.ready ? now + 15_000 : 0 });
        return true;
      case "status": {
        const status = readBackupState(state, now);
        return state.fence?.closed ? { ...status, canStart: false } : status;
      }
      case "request": {
        const { result, job } = admitBackup(state, action.request, now, crypto.randomUUID());
        if (job && state.fence?.closed) return { kind: "rejected", code: "BACKUP_BUSY" };
        if (job) write({ ...state, latest: job });
        return result;
      }
      case "transition": {
        if (state.latest === null) return false;
        if (action.change.kind === "capture" && (!state.fence?.closed || permits())) return false;
        if (action.change.kind === "finish" && action.change.recovered && state.fence?.closed)
          return false;
        const { id, generation } = action.claim;
        const latest = transitionBackup(state.latest, id, generation, action.change, now);
        if (!latest) return false;
        write({ ...state, latest });
        return true;
      }
      case "admit":
        if (state.fence?.closed) return false;
        sql.exec(
          "INSERT INTO permits (id, epoch) VALUES (?, ?)",
          action.id,
          state.fence?.epoch ?? 0,
        );
        return true;
      case "release":
        sql.exec("DELETE FROM permits WHERE id = ?", action.id);
        return true;
      case "close":
      case "drained":
      case "open": {
        const latest = state.latest;
        const fence = state.fence;
        if (
          latest === null ||
          latest.run.id !== action.id ||
          latest.generation !== action.generation
        )
          return false;
        const owned = fence?.id === action.id && fence?.generation === action.generation;
        if (action.kind === "close") {
          if (latest.run.phase !== "preparing") return false;
          if (state.fence?.closed) return owned;
          write({
            ...state,
            fence: {
              id: action.id,
              generation: action.generation,
              closed: true,
              epoch: (state.fence?.epoch ?? 0) + 1,
            },
          });
          return true;
        }
        if (action.kind === "drained") return owned && state.fence?.closed === true && !permits();
        if (latest.run.phase !== "resuming" && latest.run.phase !== "failed") return false;
        if (!owned || fence === undefined) return !fence?.closed;
        if (action.clearUnresolved) sql.exec("DELETE FROM permits WHERE epoch < ?", fence.epoch);
        write({ ...state, fence: { ...fence, closed: false } });
        return (
          sql.exec("SELECT id AS value FROM permits WHERE epoch < ? LIMIT 1", fence.epoch).toArray()
            .length === 0
        );
      }
    }
  }
}
