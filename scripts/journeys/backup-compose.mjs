import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { access, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { json, login } from "../cloudflare-consumer-acceptance.mjs";
import { updateEnvironment } from "../consumer-guides.mjs";
import { siteProbe } from "./upgrade-site.mjs";
import { inspectCutover, seedPendingWork } from "./upgrade-state.mjs";

const backupBin = "/opt/lace/workspace/packages/cli/dist/bin.js";

export async function backupComposeJourney(parent, ops) {
  const { run, workspace, secretValues, images } = ops;
  const sharp = createRequire(join(workspace, "packages/platform-node/package.json"))("sharp");
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#1188ee" } })
    .png()
    .toBuffer();
  const work = await realpath(parent);
  const backups = join(work, "backup-artifacts");
  await mkdir(backups, { mode: 0o700 });

  for (const mode of ["starter", "none"]) {
    const groups = [];
    const stage = (name) => "backup-" + mode + "-" + name;
    const provision = async (kind) => {
      const cwd = join(work, mode + "-" + kind);
      await run(stage(kind + "-generate"), process.execPath, [
        ops.generator,
        "create",
        cwd,
        mode === "none" ? "--no-site" : "--starter",
      ]);
      await ops.installPackedConsumer(cwd);
      await run(stage(kind + "-env"), "pnpm", ["env:prepare"], { cwd });
      const port = await ops.freePort();
      const base = `http://127.0.0.1:${port}/`;
      const envPath = join(cwd, ".env");
      const env = await readFile(envPath, "utf8");
      for (const [key, value] of Object.entries(parseEnv(env))) {
        if (value && /SECRET|ACCESS_KEY/u.test(key)) secretValues.add(value);
      }
      await writeFile(
        envPath,
        updateEnvironment(env, {
          LACE_API_IMAGE: images.api,
          LACE_BUILDER_IMAGE: images.builder,
          LACE_PUBLIC_BASE_URL: base,
          LACE_API_BASE_URL: base,
          LACE_HTTP_PORT: String(port),
          LACE_MINIO_BUCKET: kind + "-media",
        }),
        { mode: 0o600 },
      );
      await mkdir(join(cwd, ".lace", "data"), { recursive: true });
      if (mode === "starter") {
        const path = join(cwd, "lace.config.ts");
        const config = await readFile(path, "utf8");
        const withReference = config.replace(
          'relatedUrl: field.url({ label: "Related page" })',
          'relatedUrl: field.url({ label: "Related page" }), relatedEntry: field.reference({ models: ["home"] })',
        );
        assert.notEqual(withReference, config);
        await writeFile(path, withReference);
      }
      const project = "lace-backup-" + randomUUID();
      const compose = (label, ...args) =>
        run(stage(kind + "-" + label), "docker", ["compose", "--project-name", project, ...args], {
          cwd,
        });
      const config = JSON.parse(await compose("compose-config", "config", "--format", "json"));
      assert.ok(config.networks.backend.internal);
      assert.ok(!config.services.minio.ports && !config.services.api.ports);
      assert.equal("builder" in config.services, mode === "starter");
      groups.push(compose);
      await compose("storage", "up", "-d", "--wait", "minio");
      await compose("bucket", "run", "--rm", "--no-deps", "-T", "minio-init");
      const backup = async (label, ...args) =>
        JSON.parse(
          await compose(
            label,
            "run",
            "--rm",
            "--no-deps",
            "-T",
            "--workdir",
            "/data",
            "--volume",
            backups + ":/backup" + (kind === "target" ? ":ro" : ""),
            "api",
            "node",
            backupBin,
            "backup",
            ...args,
            "--target",
            "node",
            "--json",
          ),
        );
      const start = async () => {
        await compose("api", "up", "-d", "--wait", "--no-deps", "api");
        await compose("ingress", "up", "-d", "--wait", "--no-deps", "web");
        await ops.waitApiReady(base);
      };
      return { cwd, base, backup, compose, start };
    };

    try {
      const source = await provision("source");
      await source.compose("migrate", "run", "--rm", "--no-deps", "-T", "migrate");
      const local = (name, args = [], extra = {}) =>
        run(stage(name), "pnpm", [name, ...args], { cwd: source.cwd, ...extra });
      await local("content:sync");
      const {
        data: { token },
      } = JSON.parse(await local("auth:bootstrap", ["--json"], { intentionalReveal: true }));
      assert.ok(token);
      secretValues.add(token);
      await source.start();
      const probe = mode === "none" ? undefined : siteProbe(source.base, secretValues, png);
      const email = "backup-owner@lace.test";
      const password = randomBytes(24).toString("hex");
      secretValues.add(password);
      if (probe) {
        await probe.seed(token);
        await probe.verify("1.1.0");
      } else {
        await json(source.base, "api/v1/setup/admin", {
          method: "POST",
          headers: { origin: new URL(source.base).origin },
          json: { email, password, token },
        });
      }
      await source.compose("pause", "stop", "api", "dispatcher", ...(probe ? ["builder"] : []));
      if (probe) await seedPendingWork(source.cwd, "node");
      const before = probe && (await inspectCutover(source.cwd, "node"));
      const archive = "/backup/" + mode;
      const capture = await source.backup("create", "create", "--output", archive, "--quiesced");
      assert.equal(capture.code, "BACKUP_CREATED");
      assert.equal(capture.data.totals.objects, probe ? 1 : 0);

      const target = await provision("target");
      const plan = await target.backup("plan", "restore", archive);
      assert.equal(plan.code, "RESTORE_PLANNED");
      assert.equal(plan.data.destination.database, "/data/lace.sqlite");
      assert.equal(plan.data.destination.bucket.name, "target-media");
      await assert.rejects(access(join(target.cwd, ".lace/data/lace.sqlite")), { code: "ENOENT" });
      const restored = await target.backup(
        "apply",
        "restore",
        archive,
        "--apply",
        "--confirm-target",
        plan.data.confirmTarget,
      );
      assert.equal(restored.code, "RESTORE_VERIFIED");
      assert.equal(restored.data.backup, capture.data.backup);
      if (probe) assert.deepEqual(await inspectCutover(target.cwd, "node"), before);
      await target.start();
      if (probe) {
        probe.connect(target.base);
        await probe.verify("1.1.0");
        await probe.rebuild(target.cwd, run, stage("restored-astro"));
      } else {
        await login(target.base, email, password, secretValues);
      }
      console.info(
        `Backup Compose ${mode} passed with separate SQLite/SILO resources and a fresh sign-in`,
      );
    } finally {
      await Promise.all(
        groups.map((compose) => compose("cleanup", "down", "--volumes", "--remove-orphans")),
      );
    }
  }
}
