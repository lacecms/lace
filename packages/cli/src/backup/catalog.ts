import { createHash } from "node:crypto";
import { BackupFailure } from "./failure.js";
import type { CatalogFingerprint } from "./manifest-schema.js";
import { canonicalJson, sha256Pattern } from "./payload.js";

interface Original {
  readonly size: number;
  readonly sha256: string | null;
}

export interface MediaCatalog {
  readonly fingerprint: CatalogFingerprint;
  readonly originals: ReadonlyMap<string, Original>;
}

const pageSize = 128;
export const catalogQuery = `select * from media where id > ? order by id limit ${pageSize}`;

export async function readCatalog(
  page: (
    after: string,
  ) => readonly Record<string, unknown>[] | Promise<readonly Record<string, unknown>[]>,
  signal: AbortSignal,
): Promise<MediaCatalog> {
  const hash = createHash("sha256");
  const originals = new Map<string, Original>();
  let count = 0;
  let after = "";
  for (;;) {
    signal.throwIfAborted();
    const rows = await page(after);
    for (const row of rows) {
      const { id, storage_key: key, size, sha256, status } = row;
      if (
        typeof id !== "string" ||
        Buffer.compare(Buffer.from(id), Buffer.from(after)) <= 0 ||
        typeof key !== "string" ||
        !key ||
        typeof size !== "number" ||
        !Number.isSafeInteger(size) ||
        size < 0 ||
        (sha256 !== null && (typeof sha256 !== "string" || !sha256Pattern.test(sha256))) ||
        (status !== "active" && status !== "deleting" && status !== "delete_failed")
      )
        throw new BackupFailure(
          "invalid-media-catalog",
          "Inspect the selected database's media catalog with the matching Lace release.",
        );
      hash.update(canonicalJson(row)).update("\n");
      count += 1;
      after = id;
      if (status === "active") originals.set(key, { size, sha256 });
    }
    if (rows.length < pageSize)
      return { fingerprint: { count, sha256: hash.digest("hex") }, originals };
  }
}
