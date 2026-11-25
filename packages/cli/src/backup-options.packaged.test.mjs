import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const bin = resolve(import.meta.dirname, "../dist/bin.js");

test.each([
  ["create", "--output", "archive", "--quiesced"],
  ["create", "--target", "node", "--output", "archive"],
  ["create", "--target", "cloudflare-local", "--output", "archive", "--quiesced"],
  ["create", "--target", "node", "--output", "archive", "--quiesced", "--quiesced"],
  ["create", "--target", "node", "--output", "archive", "--quiesced", "--operator-env", "private"],
  ["restore", "archive", "--target", "cloudflare-remote"],
  ["restore", "archive", "extra", "--target", "node"],
  ["restore", "archive", "--target", "node", "--apply"],
  ["restore", "archive", "--target", "node", "--confirm-target", "a".repeat(64)],
])("backup rejects invalid arguments before loading a storage client: %s", (...args) => {
  const result = spawnSync(process.execPath, [bin, "backup", ...args, "--json"], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NODE_DEBUG: "esm" },
  });
  expect(result.status).toBe(3);
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: false,
    code: "USAGE",
    operation: `backup ${args[0]}`,
    phase: "arguments",
  });
  expect(result.stderr).not.toMatch(/backup\/command\.js|client-s3|better-sqlite3|miniflare/u);
});

test.each(["create", "restore"])("backup help loads no storage client: %s", (verb) => {
  const result = spawnSync(process.execPath, [bin, "backup", verb, "--help"], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NODE_DEBUG: "esm" },
  });
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(`Usage: lace backup ${verb}`);
  expect(result.stderr).not.toMatch(/backup\/command\.js|client-s3|better-sqlite3|miniflare/u);
});
