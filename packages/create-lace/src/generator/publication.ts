import { mkdir, open, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { errorMessage, GeneratorError } from "./error.js";
import { directoryIdentity, sameDirectory } from "./target.js";
import type { DirectoryIdentity } from "./target.js";

export async function publishInPlace(options: {
  target: string;
  identity: DirectoryIdentity;
  stage: string;
  files: readonly string[];
  addedPaths: string[];
}): Promise<void> {
  const { target, identity, stage, files, addedPaths } = options;
  const directories = new Map([[".", identity]]);

  async function ensureDirectory(relative: string): Promise<void> {
    if (relative !== ".") await ensureDirectory(dirname(relative));
    const path = join(target, relative);
    const expected = directories.get(relative);
    if (expected === undefined) {
      await mkdir(path);
      addedPaths.push(relative);
      directories.set(relative, await directoryIdentity(path));
    } else if (!sameDirectory(expected, await directoryIdentity(path))) {
      throw new GeneratorError(`Directory changed during publication: ${path}`);
    }
  }

  // Every initializer must acquire the same directory before creating payload files.
  await ensureDirectory(".lace");
  for (const file of files) {
    const bytes = await readFile(join(stage, file));
    await ensureDirectory(dirname(file));
    const path = join(target, file);
    try {
      const handle = await open(path, "wx");
      addedPaths.push(file);
      try {
        await handle.writeFile(bytes);
      } finally {
        await handle.close();
      }
    } catch (error) {
      throw new GeneratorError(`Could not publish ${path}: ${errorMessage(error)}`, {
        cause: error,
      });
    }
  }
}
