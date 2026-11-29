import { lstat, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { GeneratorError } from "./error.js";

const ALLOWED_EXISTING = new Set([".git", "README.md", "LICENSE"]);

export interface DirectoryIdentity {
  readonly dev: bigint;
  readonly ino: bigint;
}

interface TargetEntry {
  readonly name: string;
  readonly kind: "directory" | "file";
}

export interface TargetSnapshot {
  readonly identity?: DirectoryIdentity;
  readonly entries: readonly TargetEntry[];
}

export function sameDirectory(left?: DirectoryIdentity, right?: DirectoryIdentity): boolean {
  return left?.dev === right?.dev && left?.ino === right?.ino;
}

export async function directoryIdentity(path: string): Promise<DirectoryIdentity> {
  const stat = await lstat(path, { bigint: true });
  if (!stat.isDirectory()) throw new GeneratorError(`Expected a regular directory: ${path}`);
  return stat;
}

async function statIfExists(path: string) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function inspectTarget(path: string): Promise<TargetSnapshot> {
  const parent = dirname(path);
  const parentStat = await statIfExists(parent);
  if (!parentStat?.isDirectory()) {
    throw new GeneratorError(`Parent directory does not exist: ${parent}`);
  }
  const identity = await statIfExists(path);
  if (identity === undefined) return { entries: [] };
  if (!identity.isDirectory()) {
    throw new GeneratorError(`Target must be a regular directory: ${path}`);
  }
  const entries: TargetEntry[] = [];
  for (const name of (await readdir(path)).sort()) {
    if (!ALLOWED_EXISTING.has(name)) {
      throw new GeneratorError(`Target contains unsupported entry: ${name}`);
    }
    const stat = await lstat(join(path, name));
    if (stat.isSymbolicLink()) {
      throw new GeneratorError(`Allowed entry must not be a symbolic link: ${name}`);
    }
    if (stat.isDirectory() && name === ".git") entries.push({ name, kind: "directory" });
    else if (stat.isFile()) entries.push({ name, kind: "file" });
    else throw new GeneratorError(`Allowed entry has an unsupported type: ${name}`);
  }
  return { identity, entries };
}

export function sameTarget(original: TargetSnapshot, current: TargetSnapshot): boolean {
  return (
    sameDirectory(original.identity, current.identity) &&
    original.entries.length === current.entries.length &&
    original.entries.every(
      (entry, index) =>
        entry.name === current.entries[index]?.name && entry.kind === current.entries[index]?.kind,
    )
  );
}
