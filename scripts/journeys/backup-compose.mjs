import release from "../../release/alpha.json" with { type: "json" };
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { access, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";
import { json, login } from "../cloudflare-consumer-acceptance.mjs";
import { updateEnvironment } from "../consumer-guides.mjs";
import { prepareBackupSupervisor } from "./backup-compose-supervisor.mjs";
import { siteProbe } from "./upgrade-site.mjs";
import { inspectCutover, seedPendingWork } from "./upgrade-state.mjs";

const backupBin = "/opt/lace/workspace/packages/cli/dist/bin.js";

async function waitForBackupStatus(call, condition, runner) {
  const signal = AbortSignal.timeout(120_000);
  let value;
  while (!signal.aborted) {
    value = await call("admin/backups/status").catch(() => null);
    if (value && condition(value)) return value;
    if (runner.exitCode !== null || runner.signalCode !== null) break;
    await delay(500, undefined, { signal }).catch((error) => {
      if (!signal.aborted) throw error;
    });
  }
  throw new Error(
    `Backup status did not reach the expected checkpoint (${JSON.stringify(value)}, runner ${runner.exitCode ?? runner.signalCode ?? "active"}).`,
  );
}

async function managedBackup(source, backups, call, run, supervisor, diagnostics) {
  const { socketDirectory, stateDirectory } = supervisor;
  await mkdir(stateDirectory, { mode: 0o700 });
  const config = join(stateDirectory, "runner.json");
  await writeFile(
    config,
    JSON.stringify({
      target: "node",
      project: source.project,
      composeFile: join(source.cwd, "docker-compose.yml"),
      overlayFile: join(source.cwd, "docker-compose.backup.yml"),
      environmentFile: join(source.cwd, ".env"),
      socketDirectory,
      stateDirectory,
      archiveDirectory: backups,
    }),
    { mode: 0o600 },
  );
  let child;
  let closed;
  let stderr;
  function start() {
    stderr = "";
    child = supervisor.start(source.cwd, config);
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on("error", ({ message }) => {
      stderr += message;
    });
    closed = new Promise((resolve) => child.once("close", resolve));
  }
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 10_000);
    try {
      await closed;
    } finally {
      clearTimeout(timeout);
    }
  }
  start();
  try {
    const initial = await waitForBackupStatus(call, (status) => status.canStart, child);
    assert.equal(initial.latestRun, null);
    const { runId } = await call("admin/backups", {
      method: "POST",
      json: { expectedLatestRunId: null },
      headers: { "idempotency-key": randomUUID() },
    });
    const completed = await waitForBackupStatus(
      call,
      (status) =>
        status.latestRun?.id === runId && ["succeeded", "failed"].includes(status.latestRun.phase),
      child,
    );
    assert.equal(completed.latestRun.phase, "succeeded", JSON.stringify(completed.latestRun));
    await stop();
    start();
    const resumed = await waitForBackupStatus(call, (status) => status.canStart, child);
    assert.deepEqual(resumed.latestRun, completed.latestRun);
    await run("verify-managed-backup-manifest", process.execPath, [
      "-e",
      "const fs=require('node:fs');if(!JSON.parse(fs.readFileSync(process.argv[1])).completed)process.exit(1)",
      join(backups, runId, "manifest.json"),
    ]);

    const next = await call("admin/backups", {
      method: "POST",
      json: { expectedLatestRunId: runId },
      headers: { "idempotency-key": randomUUID() },
    });
    // The archive writer must fail safely if the private output already exists.
    await mkdir(join(backups, next.runId), { mode: 0o700 });
    const failed = await waitForBackupStatus(
      call,
      (status) => status.latestRun?.id === next.runId && status.latestRun.phase === "failed",
      child,
    );
    assert.equal(failed.latestRun.reason, "capture_failed");
    assert.equal(failed.latestRun.recoveryRequired, false);
    return "/backup/" + runId;
  } catch (error) {
    throw new Error(error.message + "\n" + diagnostics(stderr), { cause: error });
  } finally {
    await stop();
  }
}

async function waitForServedRelease(base) {
  const url = new URL("blog/stable-upgrade/", base);
  const signal = AbortSignal.timeout(180_000);
  while (!signal.aborted) {
    const response = await fetch(url, { signal }).catch(() => null);
    if (response?.ok) {
      const page = await response.text();
      if (page.includes("Published upgrade gallery")) return page;
    } else {
      await response?.body?.cancel();
    }
    await delay(500, undefined, { signal });
  }
  throw new Error("The starter Compose fixture did not publish its site.");
}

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
    let supervisor;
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
      if (ops.managed && kind === "source")
        supervisor = await prepareBackupSupervisor(work, images.api, run);
      const socketDirectory = kind === "source" ? supervisor?.socketDirectory : undefined;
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
        }) +
          (socketDirectory
            ? `\nLACE_BACKUP_SOCKET_DIRECTORY=${JSON.stringify(socketDirectory)}\n`
            : ""),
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
      const compose = (label, ...args) => {
        const command = [
          "compose",
          "--project-name",
          project,
          ...(socketDirectory
            ? ["-f", "docker-compose.yml", "-f", "docker-compose.backup.yml"]
            : []),
          ...args,
        ];
        const name = stage(kind + "-" + label);
        return kind === "source" && supervisor?.compose
          ? supervisor.compose(name, cwd, command)
          : run(name, "docker", command, { cwd });
      };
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
      return { cwd, base, backup, compose, start, project };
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
      let published;
      if (probe) {
        await probe.seed(token);
        await probe.verify(release.version);
        if (ops.managed) {
          const path = join(source.cwd, ".env");
          await writeFile(
            path,
            updateEnvironment(await readFile(path, "utf8"), {
              LACE_BUILD_TOKEN: probe.buildToken(),
            }),
            { mode: 0o600 },
          );
          await source.compose(
            "prepare-static-output",
            "run",
            "--rm",
            "--no-deps",
            "-T",
            "static-output-init",
          );
          await source.compose(
            "start-writers",
            "up",
            "-d",
            "--wait",
            "--no-deps",
            "builder",
            "dispatcher",
          );
          published = await waitForServedRelease(source.base);
        }
      } else {
        await json(source.base, "api/v1/setup/admin", {
          method: "POST",
          headers: { origin: new URL(source.base).origin },
          json: { email, password, token },
        });
      }
      if (!ops.managed)
        await source.compose("pause", "stop", "api", "dispatcher", ...(probe ? ["builder"] : []));
      if (probe && !ops.managed) await seedPendingWork(source.cwd, "node");
      const before = probe && !ops.managed && (await inspectCutover(source.cwd, "node"));
      let archive = "/backup/" + mode;
      let capture;
      if (ops.managed) {
        const cookie = probe ? undefined : await login(source.base, email, password, secretValues);
        const call =
          probe?.call ??
          ((path, options) =>
            json(source.base, "api/v1/" + path, {
              ...options,
              headers: { ...options?.headers, cookie, origin: new URL(source.base).origin },
            }));
        archive = await managedBackup(source, backups, call, run, supervisor, ops.sanitize);
        if (probe) {
          await probe.verify(release.version);
          assert.equal(await waitForServedRelease(source.base), published);
          const active = (
            await source.compose("resumed-writers", "ps", "--services", "--status", "running")
          ).split(/\s+/u);
          assert.ok(active.includes("builder") && active.includes("dispatcher"));
        }
      } else {
        capture = await source.backup("create", "create", "--output", archive, "--quiesced");
        assert.equal(capture.code, "BACKUP_CREATED");
        assert.equal(capture.data.totals.objects, probe ? 1 : 0);
      }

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
      if (capture) assert.equal(restored.data.backup, capture.data.backup);
      if (probe && !ops.managed) assert.deepEqual(await inspectCutover(target.cwd, "node"), before);
      await target.start();
      if (probe) {
        probe.connect(target.base);
        await probe.verify(release.version);
        await probe.rebuild(target.cwd, run, stage("restored-astro"));
      } else {
        await login(target.base, email, password, secretValues);
      }
      console.info(
        `Backup Compose ${mode} passed with separate SQLite/SILO resources and a fresh sign-in`,
      );
    } finally {
      try {
        await Promise.all(
          groups.map((compose) => compose("cleanup", "down", "--volumes", "--remove-orphans")),
        );
      } finally {
        await supervisor?.dispose();
      }
    }
  }
}
