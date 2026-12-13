import { parseJsonc } from "../scripts/cloudflare-lib.mjs";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import origin from "../release/upgrade-origin.json" with { type: "json" };
import release from "../release/alpha.json" with { type: "json" };

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const docs = "apps/docs/src/content/docs/en/latest/";
const guides = "packages/create-lace/templates/docs/";
const from = origin.generator.split("@")[1];
const earlier = release.publishedVersions.at(-2);
const compatibility = read("docs/compatibility.md");

function checkUpgrade(path, text) {
  const plain = text
    .replace(/^## Upgrading from .*$/gm, "")
    .replaceAll(/[*`]/g, "")
    .replace(/\s+/gu, " ");
  for (const id of [release.version, release.templateVersion, origin.templateVersion, from]) {
    if (!plain.includes(id)) throw new Error(path + " missing " + id);
  }
  for (const claim of [
    "upgrade from " + earlier,
    "upgrading from " + earlier,
    earlier + " is the supported direct upgrade origin",
    "direct upgrade origin is " + earlier,
    earlier + " → " + release.version,
    earlier + " to " + release.version,
  ])
    if (plain.toLowerCase().includes(claim)) throw new Error(path + " skips " + from);
}

test.each([
  docs + "getting-started/index.md",
  docs + "operations/index.md",
  guides + "lace-operations.md",
  guides + "lace-cloudflare.md",
  "docs/compatibility.md",
])("%s names the selected direct origin and both templates", (path) => {
  const text = read(path);
  checkUpgrade(path, text);
  expect(() =>
    checkUpgrade(path, text + "\nWhen upgrading from " + earlier + ", use " + release.version),
  ).toThrow(path + " skips");
});

test("permanent procedures retain earlier recovery links and require the isolated builder before dispatch", () => {
  for (const target of [
    "v1.0.0/docs/compatibility.md#upgrading-from-rc5",
    "v1.1.0/docs/compatibility.md#upgrading-from-100",
    "ed655a811f56426512618807d2107b6c8cc363a5/apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back",
    "v" + from + "/apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back",
  ])
    expect(compatibility).toContain(target);
  expect(read("CHANGELOG.md")).toContain(
    "docs/compatibility.md#upgrading-from-" + from.replaceAll(".", ""),
  );
  for (const path of [
    docs + "operations/index.md",
    guides + "lace-operations.md",
    guides + "lace-compose-production.md",
  ]) {
    const text = read(path).replace(/\s+/gu, " ");
    expect(text).toMatch(/builder.{1,80}executor.{1,50}before resuming the dispatcher/i);
  }
  for (const path of [guides + "lace-operations.md", guides + "lace-cloudflare.md"]) {
    const text = read(path);
    expect(text).toMatch(/restore (?:on isolated targets )?with the installed /);
    expect(text).toContain("installed " + from + " tools");
    expect(text).toContain("add zero entries");
  }
});

test("the handoff and deployment guides provision and verify the Worker's own Queue", () => {
  const worker = parseJsonc(read("packages/create-lace/templates/worker/wrangler.jsonc"));
  const [producer] = worker.queues.producers;
  expect(producer.binding).toBe("PUBLICATION_QUEUE");
  expect(worker.queues.consumers[0].queue).toBe(producer.queue);
  const create =
    "wrangler queues create " +
    producer.queue.replace("{{PROJECT_NAME}}", "<name>") +
    " --config worker/wrangler.jsonc";
  for (const path of [
    "docs/cloudflare-deployment-handoff.md",
    docs + "deployment/cloudflare.md",
    guides + "lace-cloudflare.md",
    guides + "lace-operations.md",
  ]) {
    const text = read(path).replaceAll("`", "").replace(/\s+/gu, " ");
    for (const requirement of [
      "Queue write permission",
      "Keep the existing queue",
      "PUBLICATION_QUEUE producer and matching consumer use the same queue",
    ])
      expect(text, path).toContain(requirement);
    if (!path.endsWith("lace-operations.md")) expect(text, path).toContain(create);
    const procedure = text.slice(text.indexOf("wrangler d1 create"));
    expect(procedure, path).toMatch(/publication Queue.*?wrangler deploy --config/);
  }
  const handoff = read("docs/cloudflare-deployment-handoff.md");
  expect(handoff.indexOf(create)).toBeLessThan(handoff.indexOf("wrangler deploy --config"));
  expect(handoff.split("## Cleanup")[1]).toMatch(
    /only disposable resources[\s\S]*preserve any existing queue/,
  );
});
