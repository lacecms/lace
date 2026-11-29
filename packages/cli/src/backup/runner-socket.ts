import { createServer } from "node:http";
import { createConnection } from "node:net";
import { chmod, lstat, unlink } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { backupHandoffSchema } from "@lacecms/contracts";
import type { BackupCoordinator } from "@lacecms/application";

async function staleSocket(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection(path);
    socket.once("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.setTimeout(1_000, () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "ECONNREFUSED"));
  });
}

export async function openRunnerSocket(directory: string, coordinator: BackupCoordinator) {
  const path = join(directory, "runner.sock");
  const previous = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (previous) {
    if (!previous.isSocket() || previous.uid !== process.getuid?.() || !(await staleSocket(path)))
      throw new Error("Invalid runner socket.");
    const current = await lstat(path);
    if (previous.dev !== current.dev || previous.ino !== current.ino)
      throw new Error("The runner socket changed.");
    await unlink(path);
  }
  const server = createServer(
    { requestTimeout: 3_000, headersTimeout: 2_000 },
    (request, response) => {
      const run = async () => {
        response.setHeader("content-type", "application/json");
        response.setHeader("cache-control", "no-store");
        if (request.method === "GET" && request.url === "/status") {
          response.end(JSON.stringify(await coordinator.status()));
          return;
        }
        if (request.method !== "POST" || request.url !== "/request") {
          response.writeHead(404).end();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of request) {
          const bytes = Buffer.from(chunk);
          size += bytes.length;
          if (size > 1_024) {
            response.writeHead(413).end();
            return;
          }
          chunks.push(bytes);
        }
        const input = v.safeParse(
          backupHandoffSchema,
          JSON.parse(Buffer.concat(chunks).toString("utf8")),
        );
        if (!input.success) {
          response.writeHead(400).end();
          return;
        }
        response.end(JSON.stringify(await coordinator.request(input.output)));
      };
      void run().catch(() => response.writeHead(503).end());
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, resolve);
  });
  try {
    await chmod(path, 0o600);
  } catch (error) {
    server.close();
    throw error;
  }
  return async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
