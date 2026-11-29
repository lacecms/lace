import { request } from "node:http";
import type { BackupCoordinator } from "@lacecms/application";

async function readSocket<Result>(
  socketPath: string,
  path: string,
  input?: object,
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const body = input && JSON.stringify(input);
    const call = request(
      {
        socketPath,
        path,
        method: body === undefined ? "GET" : "POST",
        ...(body !== undefined && {
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
          },
        }),
        signal: AbortSignal.timeout(2_000),
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 4_096) response.destroy(new Error("Invalid runner response."));
          else chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () => {
          try {
            if (response.statusCode !== 200) throw new Error("Runner is unavailable.");
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Result);
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    call.on("error", reject);
    call.end(body);
  });
}

export function nodeBackupCoordinator(socketPath: string): BackupCoordinator {
  return {
    async status() {
      try {
        return await readSocket<Awaited<ReturnType<BackupCoordinator["status"]>>>(
          socketPath,
          "/status",
        );
      } catch {
        return { availability: "unavailable", canStart: false, latestRun: null };
      }
    },
    async request(input) {
      try {
        return await readSocket<Awaited<ReturnType<BackupCoordinator["request"]>>>(
          socketPath,
          "/request",
          input,
        );
      } catch {
        return { kind: "rejected", code: "BACKUP_UNAVAILABLE" };
      }
    },
  };
}
