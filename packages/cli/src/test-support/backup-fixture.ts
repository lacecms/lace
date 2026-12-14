import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { migrateNodeDatabase, openNodeDatabase } from "@lacecms/platform-node";

const exec = promisify(execFile);
const bin = resolve(import.meta.dirname, "../../dist/bin.js");
export const original = Buffer.from("original bytes");
export const originalKey = "media/one";
export const originalHeaders = {
  "content-type": "image/png",
  "content-disposition": 'inline; filename="original.png"',
  "cache-control": "private, max-age=3600",
  "content-language": "en",
  "content-encoding": "identity",
  expires: "Thu, 01 Jan 2037 00:00:00 GMT",
  "x-amz-meta-credit": "photographer",
};
export const hash = (value: Uint8Array | string) =>
  createHash("sha256").update(value).digest("hex");

export function makeDatabase(path: string, checksum: string | null = hash(original)) {
  migrateNodeDatabase(path);
  const { connection } = openNodeDatabase(path);
  try {
    connection
      .prepare(`insert into media
      (id, storage_key, filename, mime_type, size, metadata_json, sha256, status, created_by, created_at, updated_at)
      values ('one', 'media/one', 'original.png', 'image/png', ?, '{}', ?, 'active', 'fixture-user', 1, 1)`)
      .run(original.length, checksum);
    connection
      .prepare(`insert into media
      (id, storage_key, filename, mime_type, size, metadata_json, status, created_by, created_at, updated_at)
      values ('deleted', 'media/deleted', 'deleted.png', 'image/png', 1, '{}', 'deleting', 'fixture-user', 1, 1)`)
      .run();
  } finally {
    connection.close();
  }
}

/** Makes the fixture original reachable only through a retained draft. */
export function seedRetainedBackupDraft(database: { exec(sql: string): unknown }): void {
  database.exec(`
    insert into content_models (key, kind, label, config_version, structure_hash, projection_hash, created_at, updated_at)
      values ('posts', 'collection', 'Posts', 1, 'structure', 'projection', 1, 1);
    insert into content_entries (id, model_key, created_by, created_at, updated_at)
      values ('retained', 'posts', 'fixture-user', 1, 2);
    insert into content_snapshots (id, entry_id, revision, title, fields_json, schema_version, created_at, updated_at, updated_by)
      values ('retained-draft', 'retained', 2, 'Saved article', '{"image":"one"}', 1, 1, 2, 'fixture-user');
    update content_entries set draft_snapshot_id='retained-draft', deleted_at=3,
      deleted_by='former-editor', purge_at=30, trash_sequence=1 where id='retained';
    update entry_trash_state set version=1 where singleton_key=1;
    insert into content_media_references (snapshot_id, source_key, field_path, media_id, created_at)
      values ('retained-draft', '$fields', 'image', 'one', 2);
  `);
}

function xml(value: string) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

interface StoredFixture {
  readonly body: Buffer;
  readonly headers: Record<string, string>;
}
interface S3Request {
  method: string;
  request: IncomingMessage;
  response: ServerResponse;
  bucket: string;
  key: string;
}
interface S3Options {
  readonly pageSize?: number;
  readonly intercept?: (event: S3Request) => boolean | void | Promise<boolean | void>;
}
export async function controlledS3(options: S3Options = {}) {
  const buckets = new Map<string, Map<string, StoredFixture>>();
  const calls: { bucket: string; key: string; method: string; search: string }[] = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "", "http://storage.invalid");
    const [, bucketName = "", ...parts] = url.pathname.split("/");
    const bucket = buckets.get(bucketName);
    const key = decodeURIComponent(parts.join("/"));
    const method = request.method ?? "";
    calls.push({ bucket: bucketName, key, method, search: url.search });
    if (await options.intercept?.({ method, request, response, bucket: bucketName, key })) return;
    if (!bucket) {
      response.writeHead(404).end("<Error><Code>NoSuchBucket</Code></Error>");
      return;
    }
    if (url.searchParams.get("list-type") === "2") {
      const keys = [...bucket.keys()].sort();
      const after = Number(url.searchParams.get("continuation-token") ?? 0);
      const limit = Number(url.searchParams.get("max-keys") ?? options.pageSize ?? 1);
      const page = keys.slice(after, after + limit);
      const more = after + page.length < keys.length;
      const encoding = url.searchParams.get("encoding-type");
      response.setHeader("content-type", "application/xml");
      response.end(`<ListBucketResult><Name>${bucketName}</Name><IsTruncated>${more}</IsTruncated>
        <KeyCount>${page.length}</KeyCount>
        ${more ? `<NextContinuationToken>${after + page.length}</NextContinuationToken>` : ""}
        ${encoding ? "<EncodingType>url</EncodingType>" : ""}
        ${page.map((key) => `<Contents><Key>${xml(encoding ? encodeURIComponent(key) : key)}</Key><Size>${bucket.get(key)!.body.length}</Size><ETag>"fixture"</ETag></Contents>`).join("")}
        </ListBucketResult>`);
      return;
    }
    if (method === "PUT") {
      if (request.headers["if-none-match"] !== "*" || bucket.has(key)) {
        response.writeHead(412).end("<Error><Code>PreconditionFailed</Code></Error>");
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const headers = Object.fromEntries(
        Object.entries(request.headers).flatMap(([name, value]) =>
          typeof value === "string" &&
          (name === "cache-control" ||
            name === "expires" ||
            (name.startsWith("content-") && name !== "content-length") ||
            name.startsWith("x-amz-meta-"))
            ? [[name, value]]
            : [],
        ),
      );
      bucket.set(key, { body: Buffer.concat(chunks), headers });
      response.writeHead(200).end();
      return;
    }
    const object = bucket.get(key);
    if (!object) {
      response
        .writeHead(404)
        .end("<Error><Code>NoSuchKey</Code><Message>private provider details</Message></Error>");
      return;
    }
    response
      .writeHead(200, { ...object.headers, "content-length": object.body.length })
      .end(object.body);
  });
  await new Promise<void>((done, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", done);
  });
  return {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    buckets,
    close: () => new Promise((done) => server.close(done)),
  };
}

export function nodeSettings(endpoint: string, bucket: string, path: string) {
  return {
    LACE_DATABASE_PATH: path,
    LACE_MINIO_BUCKET: bucket,
    LACE_MINIO_ENDPOINT: endpoint,
    LACE_MINIO_REGION: "us-east-1",
    LACE_MINIO_TIMEOUT_MS: "10000",
    LACE_MINIO_ACCESS_KEY: "fixture-key",
    LACE_MINIO_SECRET_KEY: "private-fixture-secret",
  };
}

export async function cli(cwd: string, env: NodeJS.ProcessEnv, args: string[], preload?: string) {
  try {
    const { stdout, stderr } = await exec(
      process.execPath,
      [...(preload ? ["--import", preload] : []), bin, "backup", ...args, "--json"],
      { cwd, env: { ...process.env, ...env }, timeout: 30_000 },
    );
    return { exit: 0, result: JSON.parse(stdout), stdout, stderr };
  } catch (error) {
    const { code, stdout, stderr } = error as { code?: unknown; stdout?: string; stderr?: string };
    if (typeof code !== "number" || stdout === undefined || stderr === undefined) throw error;
    return { exit: code, result: JSON.parse(stdout), stdout, stderr };
  }
}
