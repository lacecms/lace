import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isCliRecord } from "../shared/record.js";
import { BackupFailure } from "./failure.js";

export const sha256Pattern = /^[a-f0-9]{64}$/u;

export interface Payload {
  readonly size: number;
  readonly sha256: string;
}

export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    isCliRecord(entry)
      ? Object.fromEntries(
          Object.keys(entry)
            .sort()
            .map((name) => [name, entry[name]]),
        )
      : entry,
  );
}

export function samePayload(actual: Payload, expected: Payload): boolean {
  return actual.size === expected.size && actual.sha256 === expected.sha256;
}

export function invalidArchive(): BackupFailure {
  return new BackupFailure(
    "invalid-backup",
    "Select an intact backup with a completed manifest and private, regular payload files.",
  );
}

export async function privateDirectory(path: string): Promise<void> {
  const stat = await lstat(path);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) throw invalidArchive();
}

export async function openPrivateFile(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0) throw invalidArchive();
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

/** Optionally stage verified bytes in a new private file using the same read. */
export async function transferPayload(
  input: Readable,
  signal: AbortSignal,
  destination?: string,
  expectedSize?: number,
): Promise<Payload> {
  const hash = createHash("sha256");
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (expectedSize !== undefined && size > expectedSize) {
        done(new Error("Payload exceeds expected length."));
        return;
      }
      hash.update(chunk);
      done(null, chunk);
    },
  });
  let file;
  let output: Writable | undefined;
  try {
    file = destination === undefined ? undefined : await open(destination, "wx", 0o600);
    output =
      file?.createWriteStream({ autoClose: false }) ??
      new Writable({
        write(_chunk, _encoding, done) {
          done();
        },
      });
    await pipeline(input, meter, output, { signal });
    await file?.sync();
    if (expectedSize !== undefined && size !== expectedSize)
      throw new Error("Payload length differs.");
    return { size, sha256: hash.digest("hex") };
  } finally {
    input.destroy();
    output?.destroy();
    await file?.close();
  }
}

export async function verifyPrivatePayload(
  path: string,
  signal: AbortSignal,
  expected?: Payload,
  stage?: string,
): Promise<Payload> {
  const file = await openPrivateFile(path);
  try {
    const actual = await transferPayload(
      file.createReadStream({ autoClose: false }),
      signal,
      stage,
      expected?.size,
    );
    if (expected !== undefined && !samePayload(actual, expected)) throw invalidArchive();
    return actual;
  } finally {
    await file.close();
  }
}
