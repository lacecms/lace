import { constants, createWriteStream } from "node:fs";
import { chown, lstat, mkdir, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { privateBuildSourcePath } from "./diagnostics.js";

export function validTransferPath(path: string): boolean {
  return (
    path.length <= 4096 &&
    !/[\\\p{Cc}\ufffd]/u.test(path) &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

/** Paths below a fenced workspace can still contain links at any depth. */
export async function regularDirectory(root: string, path: string): Promise<string> {
  if (!validTransferPath(path)) throw new Error("Invalid transfer path.");
  if (!(await lstat(root)).isDirectory()) throw new Error("Invalid transfer directory.");
  let directory = root;
  for (const component of path.split("/")) {
    directory = join(directory, component);
    if (!(await lstat(directory)).isDirectory()) throw new Error("Invalid transfer directory.");
  }
  return directory;
}

/** Copies an immutable tree into a fresh destination using only normal files and directories. */
export async function copyBuildTree(
  source: string,
  destination: string,
  signal: AbortSignal,
  options: {
    readonly result?: boolean;
    readonly group?: number;
    readonly forbiddenText?: string;
  } = {},
): Promise<void> {
  if (!(await lstat(source)).isDirectory()) throw new Error("Invalid transfer directory.");
  async function copyDirectory(from: string, to: string, relative: string): Promise<void> {
    signal.throwIfAborted();
    await mkdir(to, { mode: 0o755 });
    if (options.group !== undefined) await chown(to, 1000, options.group);
    for (const name of await readdir(from)) {
      signal.throwIfAborted();
      const path = relative ? `${relative}/${name}` : name;
      if (
        !validTransferPath(path) ||
        (options.forbiddenText && path.includes(options.forbiddenText)) ||
        (options.result && (path === ".lace-release.json" || privateBuildSourcePath(path)))
      )
        throw new Error("Invalid transfer path.");
      const input = join(from, name);
      const output = join(to, name);
      const stat = await lstat(input);
      if (stat.isDirectory()) {
        await copyDirectory(input, output, path);
        continue;
      }
      await copyBuildFile(input, output, signal, options.forbiddenText);
      if (options.group !== undefined) await chown(output, 1000, options.group);
    }
  }
  await copyDirectory(source, destination, "");
}

export async function copyBuildFile(
  source: string,
  destination: string,
  signal: AbortSignal,
  forbiddenText?: string,
): Promise<void> {
  const stat = await lstat(source);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error("Invalid transfer file.");
  const handle = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const input = handle.createReadStream();
    const output = createWriteStream(destination, {
      flags: "wx",
      mode: stat.mode & 0o111 ? 0o755 : 0o644,
    });
    if (forbiddenText) {
      const secret = Buffer.from(forbiddenText);
      let tail = Buffer.alloc(0);
      const inspect = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          const bytes = Buffer.concat([tail, chunk]);
          if (bytes.includes(secret)) done(new Error("Result contains a build credential."));
          else {
            tail = Buffer.from(bytes.subarray(Math.max(0, bytes.length - secret.length + 1)));
            done(null, chunk);
          }
        },
      });
      await pipeline(input, inspect, output, { signal });
    } else await pipeline(input, output, { signal });
  } finally {
    await handle.close();
  }
}
