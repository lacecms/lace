import { createHash } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from "node:sqlite";
import { checkedInMigrations } from "@lacecms/platform-node";
import { makeDatabase, seedRetainedBackupDraft } from "./backup-fixture.js";

export const accountId = "a".repeat(32);
export const sourceId = "12345678-0000-0000-0000-123456789abc";
export const targetId = "12345678-1111-1111-1111-123456789abc";
export const privateProviderText = "private-provider-diagnostic-signed-url";
export const apiToken = "test-d1-token-private";

async function readRequest(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function sqlValue(value: SQLOutputValue): string {
  if (value === null) return "NULL";
  if (typeof value === "string") return "'" + value.replaceAll("'", "''") + "'";
  if (value instanceof Uint8Array) return "X'" + Buffer.from(value).toString("hex") + "'";
  return String(value);
}

export function populatedDump(db: DatabaseSync): string {
  const schema = db
    .prepare(
      "select type, name, sql from sqlite_schema where sql is not null and name not like 'sqlite_%' and name <> '_cf_KV' order by rowid",
    )
    .all();
  const declarations = schema.map(({ sql }) => sql + ";");
  const rows = schema.flatMap(({ type, name }) => {
    if (type !== "table") return [];
    const table = '"' + String(name).replaceAll('"', '""') + '"';
    return db
      .prepare("select * from " + table)
      .all()
      .map(
        (row) =>
          "INSERT INTO " + table + " VALUES(" + Object.values(row).map(sqlValue).join(",") + ");",
      );
  });
  return ["PRAGMA defer_foreign_keys=ON;", ...declarations, ...rows].join("\n");
}

export async function controlledD1(sourcePath: string) {
  makeDatabase(sourcePath);
  const source = new DatabaseSync(sourcePath);
  seedRetainedBackupDraft(source);
  source.exec(`
    drop table __drizzle_migrations;
    create table d1_migrations (id integer primary key autoincrement, name text not null unique, applied_at timestamp default current_timestamp);
  `);
  for (const { name } of checkedInMigrations)
    source.prepare("insert into d1_migrations (name) values (?)").run(name);
  const target = new DatabaseSync(":memory:");
  const another = new DatabaseSync(":memory:");
  for (const db of [source, target, another])
    db.exec("create table _cf_KV (key text primary key, value blob) without rowid;");
  const exported = populatedDump(source);
  const calls: { database: string | undefined; action: string | undefined }[] = [];
  let file = Buffer.alloc(0);
  let fileHash: string;
  let endpoint: string;
  const faults = { export: false, import: false, query: false };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "", endpoint);
    if (url.pathname === "/export-download") {
      response.writeHead(200).end(exported);
      return;
    }
    if (url.pathname === "/import-upload") {
      file = Buffer.from(await readRequest(request));
      response
        .writeHead(200, { etag: '"' + createHash("md5").update(file).digest("hex") + '"' })
        .end();
      return;
    }
    const rest =
      /^\/client\/v4\/accounts\/([^/]+)\/d1\/database\/([^/]+)\/(query|export|import)$/u.exec(
        url.pathname,
      );
    const [, account, database, action] = rest ?? [];
    calls.push({ database, action });
    response.setHeader("content-type", "application/json");
    const respond = (result: unknown) =>
      response.end(JSON.stringify({ success: true, errors: [], messages: [], result }));
    const reject = (status: number) =>
      response.writeHead(status).end(
        JSON.stringify({
          success: false,
          errors: [{ code: 7500, message: privateProviderText }],
          messages: [],
        }),
      );
    const db =
      database === sourceId
        ? source
        : database === targetId
          ? target
          : database === alternateId
            ? another
            : undefined;
    if (account !== accountId || request.headers.authorization !== "Bearer " + apiToken || !db) {
      reject(403);
      return;
    }
    try {
      const input = JSON.parse((await readRequest(request)).toString("utf8")) as {
        batch?: { sql: string; params: SQLInputValue[] }[];
        dump_options?: { no_data?: boolean; no_schema?: boolean; tables?: string[] };
        action?: string;
        etag?: string;
      };
      if (action === "query") {
        if (faults.query) {
          reject(403);
          return;
        }
        respond(
          input.batch?.map(({ sql, params }) => ({
            success: true,
            results: db.prepare(sql).all(...params),
          })),
        );
      } else if (action === "export") {
        if (
          faults.export ||
          database !== sourceId ||
          input.dump_options?.no_data ||
          input.dump_options?.no_schema ||
          input.dump_options?.tables?.length
        ) {
          reject(400);
          return;
        }
        respond({
          success: true,
          status: "complete",
          messages: [privateProviderText],
          result: { signed_url: endpoint + "/export-download?signed=" + privateProviderText },
        });
      } else if (action === "import") {
        if (database !== targetId) {
          reject(403);
          return;
        }
        if (input.action === "init") {
          fileHash = input.etag ?? "";
          respond({
            success: true,
            upload_url: endpoint + "/import-upload?signed=" + privateProviderText,
            filename: "private.sql",
          });
        } else if (input.action === "ingest") {
          if (faults.import || input.etag !== fileHash || !file.length) {
            respond({
              success: false,
              status: "error",
              error: privateProviderText,
              messages: [privateProviderText],
            });
            return;
          }
          db.exec("BEGIN;\n" + file.toString("utf8") + "\nCOMMIT;");
          respond({
            success: true,
            status: "complete",
            messages: [privateProviderText],
            result: {
              num_queries: 1,
              final_bookmark: "verified",
              meta: { duration: 1, rows_read: 0, rows_written: 1, size_after: 100 },
            },
          });
        } else reject(400);
      }
    } catch {
      reject(400);
    }
  });
  await new Promise<void>((accept, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", accept),
  );
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    endpoint,
    faults,
    calls,
    source,
    target,
    close: async () => {
      await new Promise((accept) => server.close(accept));
      source.close();
      target.close();
      another.close();
    },
  };
}

export const alternateId = "12345678-2222-2222-2222-123456789abc";
