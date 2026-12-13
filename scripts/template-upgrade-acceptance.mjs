import assert from "node:assert/strict";
import { parseEnv } from "node:util";
import release from "../release/alpha.json" with { type: "json" };
import { yamlDocuments } from "./docs-inputs.mjs";
import { parseJsonc } from "./cloudflare-lib.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertSecretFree } from "./consumer-security.mjs";

/** Upgrade metadata the CLI writes by design: conflict review and recovery records. */
export function upgradeMetadata(path) {
  return path.startsWith(".lace/conflicts/") || path.startsWith(".lace/upgrade/");
}

const userReadme = "# Operator site\n\nOur own deployment notes; Lace upgrades never touch them.\n";

async function files(root, prefix = "") {
  const result = {};
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(result, await files(root, path));
    else
      result[path] = createHash("sha256")
        .update(await readFile(join(root, path)))
        .digest("hex");
  }
  return result;
}

function withoutMetadata(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).filter(([path]) => !upgradeMetadata(path)));
}

/** Upgrades retained published-template projects without changing user-owned bytes. */
export async function templateUpgradeJourney(temporary, operations) {
  const { cli, generator, run, secretValues, workspace } = operations;
  // Upgrade refuses symbolic links in its paths, such as macOS's /var -> /private/var.
  const parent = await realpath(temporary);
  const upgrade = (stage, project, template, apply) => {
    console.info(`Acceptance: ${stage}`);
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "upgrade",
        "--project",
        project,
        "--template",
        template,
        ...(apply ? ["--apply"] : []),
        "--json",
      ],
      { encoding: "utf8" },
    );
    assertSecretFree(`${result.stdout}${result.stderr}`, secretValues, `${stage} output`);
    try {
      return { status: result.status, report: JSON.parse(result.stdout) };
    } catch {
      throw new Error(`${stage}: invalid JSON output\n${result.stdout}${result.stderr}`);
    }
  };

  const directories = (await readdir(join(workspace, "tests/fixtures"), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^template-\d+\.\d+\.\d+$/u.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const origin = JSON.parse(await readFile(join(workspace, "release/upgrade-origin.json"), "utf8"));
  if (directories.length !== 1 || directories[0] !== `template-${origin.templateVersion}`)
    throw new Error("Upgrade fixtures differ from supported release origin");
  const variants = directories.flatMap((directory) =>
    ["default", "cloudflare"].map((name) => ({
      name,
      version: directory.slice("template-".length),
      flags: name === "cloudflare" ? ["--cloudflare"] : [],
    })),
  );
  for (const variant of variants) {
    const { version } = variant;
    const fixture = JSON.parse(
      await readFile(
        join(workspace, `tests/fixtures/template-${version}/${variant.name}.json`),
        "utf8",
      ),
    );
    const project = join(parent, `upgrade-${version}-${variant.name}`, "acceptance-site");
    for (const [path, content] of Object.entries(fixture.files)) {
      await mkdir(dirname(join(project, path)), { recursive: true });
      await writeFile(join(project, path), content);
    }
    // The operator's own changes since generation.
    await writeFile(join(project, "README.md"), userReadme);
    await writeFile(
      join(project, "lace.config.ts"),
      `${fixture.files["lace.config.ts"]}// Operator note: keep this configuration.\n`,
    );
    await writeFile(
      join(project, "site/src/pages/index.astro"),
      `${fixture.files["site/src/pages/index.astro"]}<!-- operator page edit -->\n`,
    );
    const template = join(parent, `upgrade-${version}-${variant.name}-template`, "acceptance-site");
    await mkdir(dirname(template), { recursive: true });
    await run(`upgrade-${version}-${variant.name}-template`, "node", [
      generator,
      "create",
      template,
      "--starter",
      ...variant.flags,
    ]);
    for (const path of [
      ".env",
      ".env.local",
      ".lace/cloudflare-operator.env",
      "worker/.dev.vars",
      ...(variant.name === "cloudflare" ? ["worker/wrangler.jsonc"] : []),
    ]) {
      await mkdir(dirname(join(project, path)), { recursive: true });
      if (path === "worker/wrangler.jsonc") {
        const config = parseJsonc(fixture.files[path]);
        config.queues.producers[0].queue = config.queues.consumers[0].queue =
          "operator-publication";
        config.r2_buckets[0].bucket_name = "operator-media";
        config.d1_databases[0].database_id = "12345678-1234-4234-8234-123456789abc";
        config.images = { binding: "IMAGES" };
        await writeFile(join(project, path), JSON.stringify(config, null, 2));
      } else {
        await writeFile(join(project, path), "# operator-owned setting\n", { mode: 0o600 });
      }
    }
    if (Object.entries(origin).some(([key, value]) => fixture.provenance?.[key] !== value))
      throw new Error("Missing immutable fixture provenance");
    const baseline = JSON.parse(fixture.files[".lace/manifest.json"]);
    for (const [path, entry] of Object.entries(baseline.files)) {
      if (entry.owner !== "managed") continue;
      const hash = createHash("sha256").update(fixture.files[path]).digest("hex");
      if (hash !== entry.sha256) throw new Error(`Invalid baseline hash: ${path}`);
    }
    const isUser = (path) =>
      path === "README.md" ||
      path === "lace.config.ts" ||
      path.startsWith("site/") ||
      path.startsWith(".lace/data/") ||
      [
        ".env",
        ".env.local",
        ".lace/cloudflare-operator.env",
        "worker/.dev.vars",
        "worker/wrangler.jsonc",
      ].includes(path);
    await mkdir(join(project, ".lace/data"), { recursive: true });
    await writeFile(join(project, ".lace/data/local-state"), Buffer.from([0, 1, 255]));
    const user = Object.fromEntries(
      Object.entries(await files(project)).filter(([path]) => isUser(path)),
    );

    const targetManifest = JSON.parse(
      await readFile(join(template, ".lace/manifest.json"), "utf8"),
    );
    const newGuides = Object.entries(targetManifest.files)
      .filter(
        ([path, record]) =>
          path.startsWith("docs/") && record.owner === "managed" && !(path in fixture.files),
      )
      .map(([path]) => path);
    for (const path of newGuides) {
      await writeFile(join(project, path), "# operator guide notes\n");
      const before = await files(project);
      const collision = upgrade(
        `upgrade-${version}-${variant.name}-guide-collision`,
        project,
        template,
        true,
      );
      if (collision.status === 0 || collision.report.code !== "UPGRADE_CONFLICTS")
        throw new Error(`New guide path was overwritten: ${path}`);
      if (
        JSON.stringify(withoutMetadata(await files(project))) !==
        JSON.stringify(withoutMetadata(before))
      )
        throw new Error(`Guide collision changed project bytes: ${path}`);
      await rm(join(project, path));
      await rm(join(project, ".lace/conflicts"), { recursive: true, force: true });
    }

    // Infrastructure and documentation candidates that the current template changes;
    // an unchanged managed file cannot conflict, and at least one must change.
    for (const conflictPath of ["docker-compose.yml", ".env.example", "docs/lace-operations.md"]) {
      // Modified managed infrastructure is detected and blocks apply.
      await writeFile(
        join(project, conflictPath),
        `${fixture.files[conflictPath]}\n// operator change\n`,
      );
      const conflicted = upgrade(
        `upgrade-${version}-${variant.name}-conflict-plan`,
        project,
        template,
        false,
      );
      const conflict = conflicted.report.data?.decisions?.find(
        (decision) => decision.path === conflictPath,
      );
      if (
        conflicted.status === 0 ||
        conflicted.report.data?.conflicts !== 1 ||
        conflict?.action !== "conflict"
      )
        throw new Error(
          `upgrade-${version}-${variant.name}-conflict-plan: modified ${conflictPath} was not a conflict (${conflicted.report.code}: ${conflicted.report.message})`,
        );
      const before = await files(project);
      const refused = upgrade(
        `upgrade-${version}-${variant.name}-conflict-apply`,
        project,
        template,
        true,
      );
      if (refused.status === 0 || refused.report.code !== "UPGRADE_CONFLICTS")
        throw new Error(
          `upgrade-${version}-${variant.name}-conflict-apply: apply did not refuse the conflict (${refused.report.code}: ${refused.report.message})`,
        );
      if (
        JSON.stringify(withoutMetadata(await files(project))) !==
        JSON.stringify(withoutMetadata(before))
      )
        throw new Error(
          `upgrade-${version}-${variant.name}-conflict-apply: a refused apply changed project files`,
        );

      // Restore the managed file before checking the next conflict.
      await writeFile(join(project, conflictPath), fixture.files[conflictPath]);
      await rm(join(project, ".lace/conflicts"), { recursive: true, force: true });
    }
    const plan = upgrade(`upgrade-${version}-${variant.name}-plan`, project, template, false);
    if (
      plan.status !== 0 ||
      plan.report.data.conflicts !== 0 ||
      plan.report.data.fromVersion !== version
    )
      throw new Error(
        `upgrade-${version}-${variant.name}-plan: unexpected plan ${plan.report.code}`,
      );
    const applied = upgrade(`upgrade-${version}-${variant.name}-apply`, project, template, true);
    if (applied.status !== 0 || applied.report.code !== "UPGRADE_APPLIED")
      throw new Error(
        `upgrade-${version}-${variant.name}-apply: ${applied.report.code} ${applied.report.message}`,
      );
    const after = await files(project);
    const manifest = JSON.parse(await readFile(join(project, ".lace/manifest.json"), "utf8"));
    if (manifest.templateVersion !== targetManifest.templateVersion)
      throw new Error(
        `upgrade-${version}-${variant.name}-apply: manifest version was not advanced`,
      );
    assert.equal(manifest.templateVersion, release.templateVersion);
    for (const [path, entry] of Object.entries(targetManifest.files)) {
      if (entry.owner !== "managed") continue;
      assert.deepEqual(manifest.files[path], entry, path);
      assert.equal(after[path], entry.sha256, path);
    }
    const read = (file) => readFile(join(project, file), "utf8");
    const { dependencies } = JSON.parse(await read("package.json"));
    assert.equal(dependencies["@lacecms/cli"], release.version);
    for (const [name, value] of Object.entries(dependencies))
      if (name.startsWith("@lacecms/")) assert.equal(value, release.version, name);
    const defaults = parseEnv(await read(".env.example"));
    for (const kind of ["api", "builder"])
      assert.equal(
        defaults["LACE_" + kind.toUpperCase() + "_IMAGE"],
        release.images[kind] + ":" + release.version,
      );
    const [{ services }] = yamlDocuments(await read("docker-compose.yml"));
    assert.equal(services.dispatcher.depends_on.builder.condition, "service_healthy");
    for (const role of ["publication-executor", "preview-executor"]) {
      const service = services[role];
      assert.equal(service.image, services.builder.image);
      assert.equal(service.read_only, true);
      assert.ok(service.command.includes("dist/executor.js"));
      assert.ok(
        service.volumes.every(
          (mount) => typeof mount === "string" && !mount.includes("static-output"),
        ),
      );
      assert.equal(services.builder.depends_on[role].condition, "service_started");
    }
    const changed = plan.report.data.decisions.filter((decision) =>
      ["add", "replace", "remove"].includes(decision.action),
    );
    if (
      !changed.some(
        (decision) => decision.path === "docs/lace-operations.md" && decision.action === "replace",
      )
    )
      throw new Error(
        `upgrade-${version}-${variant.name}: managed operations guide was not updated`,
      );
    for (const decision of changed) {
      if (decision.action === "remove") {
        if (decision.path in after)
          throw new Error(
            `upgrade-${version}-${variant.name}-apply: retired ${decision.path} remains`,
          );
      } else if (after[decision.path] !== decision.targetHash) {
        throw new Error(
          `upgrade-${version}-${variant.name}-apply: ${decision.path} is not the current template`,
        );
      }
    }
    for (const path of newGuides) {
      if (!changed.some((decision) => decision.path === path && decision.action === "add"))
        throw new Error(`New managed guide was not delivered: ${path}`);
    }
    if (variant.name === "cloudflare") {
      const guide = await readFile(join(project, "docs/lace-cloudflare.md"), "utf8");
      for (const step of [
        "wrangler queues create",
        "PUBLICATION_QUEUE",
        "LACE_PUBLICATION_ADMISSION",
      ])
        if (!guide.includes(step)) throw new Error(`Cloudflare upgrade guide is missing ${step}`);
    }
    const userAfter = Object.fromEntries(Object.entries(after).filter(([path]) => isUser(path)));
    if (JSON.stringify(userAfter) !== JSON.stringify(user))
      throw new Error(
        `upgrade-${version}-${variant.name}-apply: user README, configuration or site changed`,
      );
    const repeat = upgrade(`upgrade-${version}-${variant.name}-repeat`, project, template, false);
    if (repeat.status !== 0 || repeat.report.data.changes !== 0)
      throw new Error(`upgrade-${version}-${variant.name}-repeat: upgraded project is not current`);
  }
  console.info(
    "Retained published-template projects: managed files updated, conflicts refused, user files and state preserved, and repeat plan current",
  );
}
