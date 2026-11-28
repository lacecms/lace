import { realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { boundedFile } from "../doctor/doctor-io.js";
import { operatorNames, resolveOperatorEnvironment } from "../doctor/operator-environment.js";
import { RemoteD1Database } from "../operator/d1-transport.js";
import { findWrangler } from "../operator/migrate.js";
import { parseJsonc } from "../shared/jsonc.js";
import { isCliRecord } from "../shared/record.js";
import { BackupFailure } from "./failure.js";
import type { BackupOptions } from "./options.js";

const r2Names = [
  "LACE_R2_ACCESS_KEY_ID",
  "LACE_R2_SECRET_ACCESS_KEY",
  "LACE_R2_SESSION_TOKEN",
] as const;
export const jurisdictions = ["default", "eu", "fedramp", "us"] as const;
export type Jurisdiction = (typeof jurisdictions)[number];
export const accountPattern = /^[a-f0-9]{32}$/u;
export const databaseIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
export const bucketPattern = /^[a-z0-9](?:[a-z0-9.-]{1,61})[a-z0-9]$/u;

type Values = Readonly<Record<string, string | undefined>>;
interface BucketSettings {
  readonly endpoint: string;
  readonly name: string;
  readonly region: string;
  readonly credentials: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
}

export interface NodeIdentity {
  readonly kind: "node";
  readonly database: string;
  readonly directoryId: { readonly device: string; readonly inode: string };
  readonly bucket: { readonly endpoint: string; readonly name: string };
}

export interface RemoteIdentity {
  readonly kind: "cloudflare-remote";
  readonly database: { readonly accountId: string; readonly databaseId: string };
  readonly bucket: {
    readonly accountId: string;
    readonly jurisdiction: Jurisdiction;
    readonly name: string;
  };
}

export type ResourceIdentity = NodeIdentity | RemoteIdentity;
export interface RemoteBackupTarget {
  readonly identity: RemoteIdentity;
  readonly bucket: BucketSettings;
  readonly timeout: number;
  readonly d1: RemoteD1Database;
  readonly apiToken: string;
  readonly wrangler?: string;
}
export type BackupTarget =
  | { readonly identity: NodeIdentity; readonly bucket: BucketSettings; readonly timeout: number }
  | RemoteBackupTarget;

const configuration = (reason: string, nextAction: string) =>
  new BackupFailure(reason, nextAction, "CONFIG");

function required(values: Values, name: string): string {
  const value = values[name];
  if (!value?.trim() || /[\r\n\0]/u.test(value))
    throw configuration("missing-or-invalid-setting", `Set ${name} for the selected resources.`);
  return value;
}

export function endpointOrigin(value: string): string {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid S3 endpoint.");
  return url.origin;
}

async function nodeTarget(values: Values, cwd: string): Promise<BackupTarget> {
  const path = required(values, "LACE_DATABASE_PATH");
  const hasControl = [...path].some((character) => character < " " || character === "\u007f");
  if (path !== path.trim() || path === ":memory:" || path.startsWith("file:") || hasControl)
    throw configuration(
      "invalid-database-path",
      "Set LACE_DATABASE_PATH to a file-backed SQLite path.",
    );
  const databasePath = resolve(cwd, path);
  let database: string;
  let directoryId: NodeIdentity["directoryId"];
  try {
    const parent = await realpath(dirname(databasePath));
    const metadata = await stat(parent, { bigint: true });
    if (!metadata.isDirectory()) throw new Error("Invalid SQLite parent.");
    database = join(parent, basename(databasePath));
    directoryId = { device: String(metadata.dev), inode: String(metadata.ino) };
  } catch {
    throw configuration(
      "invalid-database-parent",
      "Select an existing directory for LACE_DATABASE_PATH.",
    );
  }
  const name = required(values, "LACE_MINIO_BUCKET");
  if (!bucketPattern.test(name))
    throw configuration(
      "invalid-bucket",
      "Set LACE_MINIO_BUCKET to the dedicated private bucket name.",
    );
  let endpoint: string;
  try {
    endpoint = endpointOrigin(required(values, "LACE_MINIO_ENDPOINT"));
  } catch {
    throw configuration(
      "invalid-s3-endpoint",
      "Set LACE_MINIO_ENDPOINT to a private HTTP(S) origin without credentials, path or query.",
    );
  }
  const region = required(values, "LACE_MINIO_REGION");
  const timeoutText = required(values, "LACE_MINIO_TIMEOUT_MS");
  const timeout = Number(timeoutText);
  if (!/^[1-9]\d*$/u.test(timeoutText) || !Number.isSafeInteger(timeout) || timeout > 2_147_483_647)
    throw configuration(
      "invalid-s3-timeout",
      "Set LACE_MINIO_TIMEOUT_MS to a positive duration in milliseconds.",
    );
  return {
    identity: { kind: "node", database, directoryId, bucket: { endpoint, name } },
    bucket: {
      endpoint,
      name,
      region,
      credentials: {
        accessKeyId: required(values, "LACE_MINIO_ACCESS_KEY"),
        secretAccessKey: required(values, "LACE_MINIO_SECRET_KEY"),
      },
    },
    timeout,
  };
}

function binding(config: Record<string, unknown>, list: string, name: string) {
  const entries = config[list];
  const matches = Array.isArray(entries)
    ? entries.filter(
        (entry): entry is Record<string, unknown> => isCliRecord(entry) && entry.binding === name,
      )
    : [];
  if (matches.length !== 1)
    throw configuration(
      "ambiguous-binding",
      `Select a Wrangler config with one top-level ${name} binding.`,
    );
  return matches[0]!;
}

async function remoteTarget(
  path: string,
  values: Values,
  cwd: string,
  request: typeof fetch,
  cancellation: AbortSignal,
  managed = false,
): Promise<RemoteBackupTarget> {
  const signal = AbortSignal.any([cancellation, AbortSignal.timeout(10_000)]);
  const { values: selected } = await resolveOperatorEnvironment(path, values, cwd, signal, [
    ...operatorNames,
    ...r2Names,
  ]);
  const accountId = required(selected, "CLOUDFLARE_ACCOUNT_ID").toLowerCase();
  const databaseId = required(selected, "LACE_D1_DATABASE_ID").toLowerCase();
  const apiToken = required(selected, "CLOUDFLARE_API_TOKEN");
  const configPath = resolve(cwd, required(selected, "LACE_WRANGLER_CONFIG"));
  const accessKeyId = required(selected, "LACE_R2_ACCESS_KEY_ID");
  const secretAccessKey = required(selected, "LACE_R2_SECRET_ACCESS_KEY");
  const sessionToken = selected.LACE_R2_SESSION_TOKEN || undefined;
  if (
    !accountPattern.test(accountId) ||
    /^0+$/u.test(accountId) ||
    !databaseIdPattern.test(databaseId) ||
    /^0+$/u.test(databaseId.replaceAll("-", ""))
  )
    throw configuration(
      "invalid-d1-identity",
      "Set CLOUDFLARE_ACCOUNT_ID and LACE_D1_DATABASE_ID to real resource IDs.",
    );
  if (sessionToken !== undefined) required(selected, "LACE_R2_SESSION_TOKEN");

  let config: unknown;
  try {
    config = parseJsonc(await boundedFile(configPath, signal));
  } catch {
    throw configuration(
      "invalid-wrangler-config",
      "Select a readable standalone Wrangler JSON or JSONC config with LACE_WRANGLER_CONFIG.",
    );
  }
  if (
    !isCliRecord(config) ||
    (config.account_id !== undefined &&
      (typeof config.account_id !== "string" || config.account_id.toLowerCase() !== accountId))
  )
    throw configuration(
      "account-mismatch",
      "Match the Wrangler account_id to CLOUDFLARE_ACCOUNT_ID.",
    );
  const db = binding(config, "d1_databases", "DB");
  if (
    typeof db.database_id !== "string" ||
    db.database_id.toLowerCase() !== databaseId ||
    (db.migrations_table !== undefined && db.migrations_table !== "d1_migrations")
  )
    throw configuration(
      "database-binding-mismatch",
      "Match LACE_D1_DATABASE_ID to the top-level DB binding and use the Lace migration ledger.",
    );
  const media = binding(config, "r2_buckets", "MEDIA");
  const name = media.bucket_name;
  const jurisdiction = (
    media.jurisdiction === undefined ? "default" : media.jurisdiction
  ) as Jurisdiction;
  if (
    typeof name !== "string" ||
    !bucketPattern.test(name) ||
    name.includes("..") ||
    !jurisdictions.includes(jurisdiction)
  )
    throw configuration(
      "invalid-media-binding",
      "Set MEDIA to a real bucket_name and a supported R2 jurisdiction.",
    );

  const wrangler = managed ? undefined : await findWrangler(dirname(configPath));
  const database = { accountId, databaseId };
  const d1 = new RemoteD1Database({ ...database, apiToken }, (url, options) =>
    request(url, {
      ...options,
      redirect: "error",
      signal: AbortSignal.any([cancellation, AbortSignal.timeout(15_000)]),
    }),
  );
  if (!managed) {
    const probe = await d1.prepare("select 1 as ready").first<{ ready: number }>();
    if (probe?.ready !== 1)
      throw new BackupFailure(
        "d1-identity-unverified",
        "Check D1 access to the selected account and DB binding.",
      );
  }
  const suffix = jurisdiction === "default" ? "" : `.${jurisdiction}`;
  return {
    identity: { kind: "cloudflare-remote", database, bucket: { accountId, jurisdiction, name } },
    bucket: {
      endpoint: `https://${accountId}${suffix}.r2.cloudflarestorage.com`,
      name,
      region: "auto",
      credentials: { accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}) },
    },
    timeout: 60_000,
    d1,
    apiToken,
    ...(wrangler === undefined ? {} : { wrangler }),
  };
}

export function selectManagedRemoteBackupTarget(
  operatorEnv: string,
  request: typeof fetch,
  signal: AbortSignal,
): Promise<RemoteBackupTarget> {
  return remoteTarget(operatorEnv, {}, dirname(operatorEnv), request, signal, true);
}

export function selectBackupTarget(
  options: Pick<BackupOptions, "target" | "operatorEnv">,
  values: Values = process.env,
  cwd = process.cwd(),
  request: typeof fetch = fetch,
  signal: AbortSignal = new AbortController().signal,
): Promise<BackupTarget> {
  if (options.target === "node") return nodeTarget(values, cwd);
  if (options.operatorEnv === undefined)
    throw configuration("operator-file-required", "Select a private file with --operator-env.");
  return remoteTarget(options.operatorEnv, values, cwd, request, signal);
}
