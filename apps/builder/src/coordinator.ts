import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import { createBuilderHandler } from "./server/handler.js";
import { FixedCommandBuilder } from "./runner/runner.js";
import { parseSiteOutputSettings } from "./runner/settings.js";
import { parsePreviewRunnerSettings } from "./runner/preview-settings.js";
import { fixedPreviewRunner } from "./runner/preview-runner.js";
import { pinPreviewSource } from "./runner/preview-source.js";
import { builderNamespaceIsSupervised } from "./runner/process.js";
import { BuildExchange, exchangeRoot } from "./runner/exchange.js";

const secret = process.env.LACE_BUILDER_SECRET;
const apiBaseUrl = process.env.LACE_API_BASE_URL;
const buildToken = process.env.LACE_BUILD_TOKEN;
const previewOnly = process.env.LACE_BUILDER_MODE === "preview";
if (apiBaseUrl === undefined)
  throw new Error("Missing builder configuration: LACE_API_BASE_URL is required.");
if (!previewOnly && (secret === undefined || buildToken === undefined))
  throw new Error(
    "Missing builder configuration: LACE_BUILDER_SECRET and LACE_BUILD_TOKEN are required.",
  );

const siteOutput = parseSiteOutputSettings(process.env);
const shutdown = new AbortController();
const exchange = new BuildExchange({
  ...(!previewOnly && { publication: exchangeRoot("publication") }),
  preview: exchangeRoot("preview"),
});

const settings = {
  sourceRoot: "/source",
  siteDirectory: process.env.LACE_BUILD_SITE_DIR ?? "site",
  outputDirectory: process.env.LACE_BUILD_OUTPUT_DIR ?? "dist",
  workRoot: "/work",
  outputRoot: "/output",
  execute: exchange.execute,
  stop: shutdown.signal,
  apiBaseUrl,
};
const publication =
  !previewOnly && secret !== undefined && buildToken !== undefined
    ? { secret, builder: new FixedCommandBuilder({ ...settings, buildToken }), buildToken }
    : undefined;
const preview = builderNamespaceIsSupervised()
  ? parsePreviewRunnerSettings(process.env, siteOutput.siteUrl)
  : undefined;
for (const name of await readdir(settings.workRoot)) {
  if (/^(?:preview|build)-[A-Za-z0-9]{6}$/u.test(name))
    await rm(join(settings.workRoot, name), { recursive: true, force: true });
}
const handler = createBuilderHandler({
  ...(publication && {
    secret: publication.secret,
    build: (request) => publication.builder.build(request),
  }),
  ...(preview && {
    preview: {
      secret: preview.secret,
      confirmStopped: () => exchange.confirmStopped("preview"),
      pin: async () => {
        await exchange.ready("preview");
        return pinPreviewSource(settings.sourceRoot, settings);
      },
      execute: (job, commit, signal) =>
        fixedPreviewRunner({
          ...settings,
          settings: preview,
          publicationSecrets: publication ? [publication.secret, publication.buildToken] : [],
        })(job, commit, AbortSignal.any([signal, shutdown.signal])),
    },
  }),
});
const active = new Set<Promise<void>>();
let stopping = false;
const server = createServer((request, response) => {
  if (stopping) {
    response.writeHead(503).end();
    return;
  }
  const task = handler(request, response).catch(() => {
    if (!response.headersSent) response.writeHead(500, { "content-type": "application/json" });
    response.end('{"status":"failed","reason":"build_failed"}');
  });
  active.add(task);
  void task.finally(() => active.delete(task));
});
server.listen(8788, "0.0.0.0");
const stop = async () => {
  if (stopping) return;
  stopping = true;
  shutdown.abort();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.allSettled(active);
};
process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
