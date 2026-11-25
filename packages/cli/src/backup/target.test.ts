import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { resolveOperatorEnvironment } from "../doctor/operator-environment.js";
import { selectBackupTarget } from "./target.js";

const accountId = "a".repeat(32);
const databaseId = "12345678-abcd-1234-abcd-123456789abc";
const options = { target: "cloudflare-remote", operatorEnv: "operator.env" } as const;
const config = {
  account_id: accountId,
  d1_databases: [{ binding: "DB", database_id: databaseId }],
  r2_buckets: [{ binding: "MEDIA", bucket_name: "project-media", jurisdiction: "eu" }],
};
const provider = vi.fn<typeof fetch>();
let cwd: string;

beforeEach(async () => {
  provider
    .mockReset()
    .mockImplementation(async () =>
      Response.json({ success: true, result: [{ success: true, results: [{ ready: 1 }] }] }),
    );
  cwd = await mkdtemp(join(tmpdir(), "lace-backup-target-"));
  await mkdir(join(cwd, "node_modules", ".bin"), { recursive: true });
  await writeFile(join(cwd, "node_modules", ".bin", "wrangler"), "", { mode: 0o700 });
  await writeFile(join(cwd, "wrangler.jsonc"), JSON.stringify(config));
  await writeFile(
    join(cwd, options.operatorEnv),
    [
      `CLOUDFLARE_ACCOUNT_ID=${accountId}`,
      "CLOUDFLARE_API_TOKEN=file-token",
      `LACE_D1_DATABASE_ID=${databaseId}`,
      "LACE_WRANGLER_CONFIG=wrangler.jsonc",
      "LACE_R2_ACCESS_KEY_ID=r2-key",
      "LACE_R2_SECRET_ACCESS_KEY=r2-secret",
      "LACE_R2_SESSION_TOKEN=r2-session",
    ].join("\n"),
    { mode: 0o600 },
  );
});
afterEach(async () => rm(cwd, { recursive: true, force: true }));

test.each(["default", "eu", "fedramp", "us"])(
  "resolves explicit DB and MEDIA identities in %s",
  async (jurisdiction) => {
    await writeFile(
      join(cwd, "wrangler.jsonc"),
      JSON.stringify({
        ...config,
        r2_buckets: [{ ...config.r2_buckets[0], jurisdiction }],
      }),
    );
    const target = await selectBackupTarget(
      options,
      { CLOUDFLARE_API_TOKEN: "process-token" },
      cwd,
      provider,
    );
    expect(target.identity).toEqual({
      kind: "cloudflare-remote",
      database: { accountId, databaseId },
      bucket: { accountId, jurisdiction, name: "project-media" },
    });
    expect(target.bucket.endpoint).toBe(
      `https://${accountId}${jurisdiction === "default" ? "" : `.${jurisdiction}`}.r2.cloudflarestorage.com`,
    );
    expect(target.bucket.credentials).toEqual({
      accessKeyId: "r2-key",
      secretAccessKey: "r2-secret",
      sessionToken: "r2-session",
    });
    expect(provider).toHaveBeenCalledWith(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`,
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: "Bearer process-token" }),
        redirect: "error",
      }),
    );
  },
);

test.each([
  { account_id: "b".repeat(32) },
  { d1_databases: [...config.d1_databases, ...config.d1_databases] },
  { d1_databases: [{ binding: "DB", database_id: "00000000-0000-0000-0000-000000000000" }] },
  { r2_buckets: [] },
  { r2_buckets: [{ binding: "MEDIA", bucket_name: "project-media", jurisdiction: "unknown" }] },
])("refuses mismatched or ambiguous bindings before provider access", async (overrides) => {
  await writeFile(join(cwd, "wrangler.jsonc"), JSON.stringify({ ...config, ...overrides }));
  await expect(selectBackupTarget(options, {}, cwd, provider)).rejects.toMatchObject({
    code: "CONFIG",
  });
  expect(provider).not.toHaveBeenCalled();
});

test("rejects empty overrides, unsafe files and R2 settings outside backup", async () => {
  await expect(
    selectBackupTarget(options, { LACE_R2_ACCESS_KEY_ID: "" }, cwd, provider),
  ).rejects.toMatchObject({ code: "CONFIG" });
  await expect(resolveOperatorEnvironment(options.operatorEnv, {}, cwd)).rejects.toMatchObject({
    diagnosticKind: "operator-file",
  });
  await symlink(join(cwd, options.operatorEnv), join(cwd, "linked.env"));
  await expect(
    selectBackupTarget({ ...options, operatorEnv: "linked.env" }, {}, cwd, provider),
  ).rejects.toMatchObject({ diagnosticKind: "operator-file" });
  await chmod(join(cwd, options.operatorEnv), 0o644);
  await expect(selectBackupTarget(options, {}, cwd, provider)).rejects.toMatchObject({
    diagnosticKind: "operator-file",
  });
  expect(provider).not.toHaveBeenCalled();
});

test("provider response details stay private", async () => {
  provider.mockResolvedValueOnce(new Response("private-provider-details", { status: 403 }));
  await expect(selectBackupTarget(options, {}, cwd, provider)).rejects.toMatchObject({
    message: "Cloudflare D1 request failed (HTTP 403).",
    diagnosticKind: "d1-auth",
  });
});

test("Node selects a canonical SQLite path and credential-free S3 identity", async () => {
  const values = {
    LACE_DATABASE_PATH: "data.sqlite",
    LACE_MINIO_BUCKET: "source-media",
    LACE_MINIO_ENDPOINT: "http://silo:9000",
    LACE_MINIO_REGION: "us-east-1",
    LACE_MINIO_TIMEOUT_MS: "5000",
    LACE_MINIO_ACCESS_KEY: "private-key",
    LACE_MINIO_SECRET_KEY: "private-secret",
  };
  const options = { target: "node", operatorEnv: undefined } as const;
  const target = await selectBackupTarget(options, values, cwd, provider);
  expect(target.identity).toEqual({
    kind: "node",
    database: expect.stringMatching(/\/data\.sqlite$/u),
    directoryId: {
      device: expect.stringMatching(/^\d+$/u),
      inode: expect.stringMatching(/^\d+$/u),
    },
    bucket: { name: "source-media", endpoint: "http://silo:9000" },
  });
  await expect(
    selectBackupTarget(options, { ...values, LACE_DATABASE_PATH: ":memory:" }, cwd, provider),
  ).rejects.toMatchObject({ code: "CONFIG" });
  await expect(
    selectBackupTarget(
      options,
      { ...values, LACE_MINIO_ENDPOINT: "http://token@host/" },
      cwd,
      provider,
    ),
  ).rejects.toMatchObject({ code: "CONFIG" });
  expect(provider).not.toHaveBeenCalled();
});
