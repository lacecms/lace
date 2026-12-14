import { expect, test } from "vitest";
import { defineCollection, defineConfig } from "@lacecms/config";
import { builtInBlocks, field } from "@lacecms/content";
import * as platform from "../dist/index.js";
import { openNodeTestRuntime } from "./test-support/node-runtime-harness.ts";

import { internalLinkHttpContract } from "../../../tests/fixtures/internal-link-http.mjs";
test("Node HTTP destination status and impact acknowledgment contract", async () => {
  const layout = { mode: "tabs", groups: [{ key: "main", label: "Main", fields: ["note"] }] };
  const config = await defineConfig({
    blocks: [builtInBlocks.cta],
    content: [
      defineCollection({
        key: "notes",
        route: "/notes/:slug",
        version: 1,
        fields: { note: field.text() },
        blocks: ["cta"],
        layout,
      }),
    ],
  });
  const actor = { id: "ce9b-admin", role: "admin" };
  const { request, runtime } = await openNodeTestRuntime(platform, {
    config,
    actor,
    sync: true,
  });
  // Moving to Trash rechecks the session actor's live account inside the write.
  runtime.database.connection
    .prepare(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values (?, '', ?, 1, ?, 0, 1, 1)",
    )
    .run(actor.id, "admin@lace.test", actor.role);
  const journey = await internalLinkHttpContract(async (path, init) => {
    const response = await request(path, {
      method: init.method,
      headers: init.headers,
      ...(init.json === undefined ? {} : { body: JSON.stringify(init.json) }),
    });
    return { response, body: response.status === 204 ? undefined : await response.json() };
  }, expect);
  const { internalLinkBuildContract } =
    await import("../../../tests/fixtures/internal-link-build.mjs");
  await internalLinkBuildContract(journey, expect);
}, 60_000);
