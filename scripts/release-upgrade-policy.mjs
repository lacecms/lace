import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { digestPattern } from "./release-image-identity.mjs";
import { releaseChannel } from "./release-model.mjs";

// Resolve only repository-owned inputs. Saved releases retain their original
// declaration and publication record after the single fixture pair moves on.
export function resolveUpgradePolicy(release, root = resolve(import.meta.dirname, "..")) {
  const { version, channel, templateVersion } = release;
  const read = (file) => JSON.parse(readFileSync(join(root, file), "utf8"));
  try {
    assert.equal(channel, releaseChannel(version), "release channel");
    assert.equal(release.generatorVersion, version, "generator version");
    if (channel === "next" || version === "1.0.0") return null;
    const selected = read("release/alpha.json");
    const current = selected.version === version;
    const policy = read("release/upgrade-policy.json")[version];
    assert.ok(policy, "missing target declaration");
    assert.equal(policy.templateVersion, templateVersion, "target template");
    const { origin, migrations } = policy;
    assert.equal(releaseChannel(origin), "latest");
    const history = selected.publishedVersions.filter((v) => releaseChannel(v) === "latest");
    const position = current ? history.length : history.indexOf(version);
    assert.ok(position > 0 && history[position - 1] === origin, "wrong direct origin");
    assert.deepEqual(
      migrations,
      version === "1.2.0" ? ["0007_publication_groups"] : [],
      "unsupported migration policy",
    );
    const recorded = read(`release/published-${origin}.json`);
    assert.match(recorded.sourceRevision, /^[a-f0-9]{40}$/u);
    assert.match(recorded.generatorSha256, /^[a-f0-9]{64}$/u);
    assert.match(recorded.npm["create-lace"], /^sha512-[A-Za-z0-9+/]{86}==$/u);
    for (const kind of ["api", "builder"]) {
      const image = recorded.images[kind];
      assert.match(image.index, digestPattern);
      for (const platform of ["amd64", "arm64"])
        assert.match(image.platforms[platform], digestPattern);
    }
    if (!["1.0.0", "1.1.0"].includes(origin)) {
      assert.equal(recorded.version, origin);
      assert.equal(recorded.tag, "v" + origin);
    }
    const result = { version, origin, recorded, migrations };
    if (!current) return result;
    assert.equal(selected.channel, channel);
    assert.equal(selected.templateVersion, templateVersion);
    assert.deepEqual(release.publishedVersions, selected.publishedVersions);
    const provenance = read("release/upgrade-origin.json");
    assert.match(recorded.templateVersion, /^\d+\.\d+\.\d+$/u);
    assert.deepEqual(
      provenance,
      {
        generator: "create-lace@" + origin,
        templateVersion: recorded.templateVersion,
        sourceRevision: recorded.sourceRevision,
        archiveSha256: recorded.generatorSha256,
        registryIntegrity: recorded.npm["create-lace"],
      },
      "origin provenance",
    );
    const fixtures = {};
    for (const [kind, name] of [
      ["node", "default"],
      ["cloudflare", "cloudflare"],
    ]) {
      const fixture = read(`tests/fixtures/template-${provenance.templateVersion}/${name}.json`);
      assert.deepEqual(fixture.provenance, provenance, name + " fixture provenance");
      const manifest = JSON.parse(fixture.files[".lace/manifest.json"]);
      assert.equal(manifest.templateVersion, provenance.templateVersion);
      assert.equal(
        Object.hasOwn(fixture.files, "worker/wrangler.jsonc"),
        kind === "cloudflare",
        name + " fixture variant",
      );
      assert.equal(manifest.files["package.json"].owner, "managed");
      for (const [path, entry] of Object.entries(manifest.files)) {
        if (entry.owner !== "managed") continue;
        assert.equal(
          createHash("sha256").update(fixture.files[path]).digest("hex"),
          entry.sha256,
          name + " fixture " + path,
        );
      }
      fixtures[kind] = fixture;
    }
    return { ...result, provenance, fixtures };
  } catch (error) {
    throw new Error(`Invalid upgrade policy for ${version}: ${error.message}`, { cause: error });
  }
}
