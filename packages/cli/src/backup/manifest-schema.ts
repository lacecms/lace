import { isAbsolute } from "node:path";
import * as v from "valibot";
import { sha256Pattern } from "./payload.js";
import {
  accountPattern,
  bucketPattern,
  databaseIdPattern,
  endpointOrigin,
  jurisdictions,
} from "./target.js";

const size = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const sha256 = v.pipe(v.string(), v.regex(sha256Pattern));
const accountId = v.pipe(v.string(), v.regex(accountPattern));
const bucketName = v.pipe(v.string(), v.regex(bucketPattern));
const timestamp = v.pipe(
  v.string(),
  v.check((value) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value),
);
const endpoint = v.pipe(
  v.string(),
  v.check((value) => {
    try {
      return endpointOrigin(value) === value;
    } catch {
      return false;
    }
  }),
);
const filesystemId = v.pipe(v.string(), v.regex(/^\d+$/u));
const nodeIdentity = v.strictObject({
  kind: v.literal("node"),
  database: v.pipe(v.string(), v.check(isAbsolute)),
  directoryId: v.strictObject({ device: filesystemId, inode: filesystemId }),
  bucket: v.strictObject({ endpoint, name: bucketName }),
});
const remoteIdentity = v.strictObject({
  kind: v.literal("cloudflare-remote"),
  database: v.strictObject({
    accountId,
    databaseId: v.pipe(v.string(), v.regex(databaseIdPattern)),
  }),
  bucket: v.strictObject({ accountId, jurisdiction: v.picklist(jurisdictions), name: bucketName }),
});
const header = v.pipe(
  v.string(),
  v.check((value) => !/[\r\n\0]/u.test(value)),
);
const metadata = v.strictObject({
  cacheControl: v.optional(header),
  contentDisposition: v.optional(header),
  contentEncoding: v.optional(header),
  contentLanguage: v.optional(header),
  contentType: v.optional(header),
  expires: v.optional(timestamp),
  user: v.record(v.pipe(v.string(), v.regex(/^[a-z0-9_.-]+$/iu)), header),
});
const objectPayload = v.strictObject({
  key: v.pipe(
    v.string(),
    v.minLength(1),
    v.check(
      (value) =>
        !value.startsWith("media-thumbnails/") &&
        !value.includes("\0") &&
        Buffer.byteLength(value) <= 1024,
    ),
  ),
  blob: sha256,
  size,
  sha256,
  metadata,
});
const databasePayload = v.strictObject({
  file: v.picklist(["database.sqlite", "database.sql"]),
  size: v.pipe(size, v.minValue(1)),
  sha256,
});
const ledger = v.array(
  v.union([
    v.strictObject({ createdAt: size, hash: sha256 }),
    v.strictObject({ name: v.pipe(v.string(), v.regex(/^\d+_[a-z0-9_]+\.sql$/iu)) }),
  ]),
);

export const manifestSchema = v.strictObject({
  formatVersion: v.literal(1),
  completed: v.literal(true),
  consistency: v.literal("operator-quiesced"),
  startedAt: timestamp,
  completedAt: timestamp,
  release: v.pipe(v.string(), v.regex(/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/u)),
  source: v.variant("kind", [nodeIdentity, remoteIdentity]),
  ledger,
  catalog: v.strictObject({ count: size, sha256 }),
  database: databasePayload,
  objects: v.array(objectPayload),
  totals: v.strictObject({ objects: size, bytes: size }),
});

export type Manifest = v.InferOutput<typeof manifestSchema>;
export type ObjectPayload = v.InferOutput<typeof objectPayload>;
export type ObjectMetadata = v.InferOutput<typeof metadata>;
export type CatalogFingerprint = Manifest["catalog"];
export type Ledger = Manifest["ledger"];
