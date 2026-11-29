import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test("acceptance runner redacts failed child output and cleans temporary state", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "lace-acceptance-self-test-"));
  try {
    const secret = "test-secret-never-print-2357";
    const result = spawnSync("node", ["scripts/generated-project-acceptance.mjs", "self-test"], {
      encoding: "utf8",
      env: { ...process.env, TMPDIR: scratch, LACE_ACCEPTANCE_SECRET_SENTINEL: secret },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("forced-failure");
    expect(result.stderr).toContain("[REDACTED]");
    expect(`${result.stdout}${result.stderr}`).not.toContain(secret);
    expect(await readdir(scratch)).toEqual([]);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
