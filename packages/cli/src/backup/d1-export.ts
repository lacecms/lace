import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { boundedJson } from "../doctor/doctor-io.js";
import { isCliRecord } from "../shared/record.js";
import { BackupFailure } from "./failure.js";
import { transferPayload } from "./payload.js";
import type { RunnerClaim } from "./runner.js";
import type { RunnerJournal } from "./runner-journal.js";
import type { RemoteIdentity } from "./target.js";

type Database = RemoteIdentity["database"];
type ExportState =
  | { readonly stage: "starting" }
  | { readonly stage: "polling"; readonly bookmark: string }
  | { readonly stage: "terminal"; readonly outcome: "complete" | "error" };

const failure = () =>
  new BackupFailure(
    "managed-d1-export-unconfirmed",
    "Check the private runner journal and confirm the selected D1 export before resuming the installation.",
  );

const safeBookmark = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 512 && /^[!-~]+$/u.test(value);

export class ManagedD1Export {
  private readonly key: string;
  private readonly endpoint: URL;

  public constructor(
    claim: RunnerClaim,
    database: Database,
    private readonly apiToken: string,
    private readonly journal: RunnerJournal,
    private readonly request: typeof fetch = fetch,
    private readonly pollMilliseconds = 1_000,
  ) {
    this.key = [
      "d1-export",
      claim.id,
      claim.generation,
      database.accountId,
      database.databaseId,
    ].join(":");
    const account = encodeURIComponent(database.accountId);
    const id = encodeURIComponent(database.databaseId);
    this.endpoint = new URL(
      `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/export`,
    );
  }

  public async capture(output: string, signal: AbortSignal): Promise<void> {
    try {
      signal.throwIfAborted();
      if (this.journal.read(this.key) !== undefined) throw failure();
      this.journal.write(this.key, { stage: "starting" } satisfies ExportState);
      const terminal = await this.poll(signal);
      if (terminal.status !== "complete") throw failure();
      const raw = isCliRecord(terminal.result) ? terminal.result.signed_url : undefined;
      if (typeof raw !== "string") throw failure();
      const url = new URL(raw);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash)
        throw failure();
      const response = await this.request(url, { redirect: "error", signal });
      if (!response.ok || response.body === null) {
        await response.body?.cancel();
        throw failure();
      }
      await transferPayload(Readable.fromWeb(response.body), signal, output);
    } catch {
      throw failure();
    }
  }

  public async settled(signal: AbortSignal): Promise<boolean> {
    const state = this.journal.read<ExportState>(this.key);
    if (state === undefined || state.stage === "terminal") return true;
    if (state.stage !== "polling") return false;
    try {
      await this.poll(signal, state.bookmark);
      return true;
    } catch {
      return false;
    }
  }

  private async poll(signal: AbortSignal, savedBookmark?: string) {
    let bookmark = savedBookmark;
    for (;;) {
      signal.throwIfAborted();
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
      const response = await this.request(this.endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiToken}`, "content-type": "application/json" },
        redirect: "error",
        signal: requestSignal,
        body: JSON.stringify({
          output_format: "polling",
          ...(bookmark && { current_bookmark: bookmark }),
        }),
      });
      const envelope = await boundedJson(response, requestSignal);
      const result = isCliRecord(envelope) && envelope.success === true ? envelope.result : null;
      if (!response.ok || !isCliRecord(result)) throw failure();
      if (
        bookmark !== undefined &&
        result.at_bookmark !== undefined &&
        result.at_bookmark !== bookmark
      )
        throw failure();
      if (result.status === "complete" || result.status === "error") {
        this.journal.write(this.key, {
          stage: "terminal",
          outcome: result.status,
        } satisfies ExportState);
        return result;
      }
      if (!safeBookmark(result.at_bookmark) || result.success !== true) throw failure();
      bookmark = result.at_bookmark;
      this.journal.write(this.key, { stage: "polling", bookmark } satisfies ExportState);
      await delay(this.pollMilliseconds, undefined, { signal });
    }
  }
}
