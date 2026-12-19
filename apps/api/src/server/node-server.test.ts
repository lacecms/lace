import { expect, test, vi } from "vitest";
import { createServer, IncomingMessage } from "node:http";
import { connect, Socket } from "node:net";
import {
  applyPreparedConfigurationSynchronization,
  prepareConfigurationSynchronization,
} from "@lacecms/application";
import { actorId, mediaId, unixMilliseconds } from "@lacecms/domain";
import * as platform from "@lacecms/platform-node";
import {
  createTestActorResolver,
  minioTestEnvironment,
  openNodeTestRuntime,
} from "@lacecms/platform-node/test";
import {
  createNodeDevelopmentGateway,
  proxyNodeDevelopmentUpgrade,
  startNodeServer,
} from "./node-server.js";
import { loadProjectConfig } from "../config/project-config.js";
import { readCompleteBuildExport } from "@lacecms/test-utils";

function objectField(value: unknown, key: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || !(key in value))
    throw new Error(`Missing ${key}`);
  const field = Reflect.get(value, key);
  if (typeof field !== "object" || field === null || Array.isArray(field))
    throw new Error(`Invalid ${key}`);
  return field;
}
function stringField(value: unknown, key: string): string {
  if (typeof value !== "object" || value === null || !(key in value))
    throw new Error(`Missing ${key}`);
  const field: unknown = Reflect.get(value, key);
  if (typeof field !== "string") throw new Error(`Invalid ${key}`);
  return field;
}

const admin = { id: actorId("integration-admin"), role: "admin" } as const;
const { anonymousActorResolver, parseNodeRuntimeSettings } = platform;
const runtimeEnvironment = Object.freeze({
  LACE_AUTH_SECRET: "test-auth-secret-that-is-long-enough-for-better-auth",
  LACE_PUBLIC_BASE_URL: "https://public.lace.test/",
});

async function fixture({ actors = createTestActorResolver(admin) } = {}) {
  const config = await loadProjectConfig();
  const deletedKeys: string[] = [];
  const storage: import("@lacecms/application").ObjectStorage = {
    createReadUrl: async () => "memory-object://media",
    delete: async (key) => {
      deletedKeys.push(key);
    },
    get: async () => null,
    put: async (input) => ({
      contentType: input.contentType,
      key: input.key,
      size: 0,
    }),
  };
  const harness = await openNodeTestRuntime(platform, {
    config,
    actors,
    storage,
    runtimeDefaults: true,
    settings: runtimeEnvironment,
  });
  const { runtime } = harness;
  const settings = { ...harness.settings, port: 0 };
  const prepared = await prepareConfigurationSynchronization({
    models: config.runtime.content,
    state: runtime.repository,
  });
  let value = 1;
  await applyPreparedConfigurationSynchronization({
    clock: { now: () => unixMilliseconds(100) },
    ids: { next: () => `sync-${++value}` },
    models: config.runtime.content,
    prepared,
    target: runtime.repository,
  });
  const server = await startNodeServer({ runtime, settings });
  return {
    close: async () => {
      await server.close();
      await harness.close();
    },
    runtime,
    server,
    storage: { deletedKeys },
  };
}

async function json(
  server: Awaited<ReturnType<typeof startNodeServer>>,
  path: string,
  init?: RequestInit,
) {
  const response = await fetch(new URL(path, server.url), init);
  return {
    body: response.status === 204 || response.status === 304 ? undefined : await response.json(),
    response,
  };
}

test("serves the seeded lifecycle through an actual Node listener", async () => {
  const value = await fixture();
  try {
    const models = await json(value.server, "/api/v1/admin/content-models?config=ignored.ts");
    expect(models.response.status).toBe(200);
    expect(models.body).toMatchObject({
      items: [
        { key: "home" },
        { key: "about" },
        { key: "posts" },
        { key: "notes" },
        { key: "settings" },
        { key: "navigation" },
      ],
    });
    const created = await json(value.server, "/api/v1/admin/models/posts/entries", {
      body: JSON.stringify({
        blocks: [],
        fields: { publishedAt: "2026-09-24" },
        slug: "first",
        title: "Initial",
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(created.response.status).toBe(201);
    const entryId = stringField(created.body, "id");
    const saved = await json(value.server, `/api/v1/admin/entries/${entryId}/draft`, {
      body: JSON.stringify({
        blocks: [],
        expectedRevision: 1,
        fields: { publishedAt: "2026-09-24" },
        slug: "first",
        title: "Published title",
      }),
      headers: { "content-type": "application/json" },
      method: "PUT",
    });
    expect(saved.body).toMatchObject({ draft: { revision: 2 } });
    expect(
      (
        await json(value.server, `/api/v1/admin/entries/${entryId}/publish`, {
          body: JSON.stringify({ expectedRevision: 2 }),
          headers: { "content-type": "application/json" },
          method: "POST",
        })
      ).response.status,
    ).toBe(200);
    const publicBeforeDraftChange = await json(
      value.server,
      "/api/v1/public/collections/posts/first",
    );
    expect(publicBeforeDraftChange).toMatchObject({
      body: { entry: { title: "Published title" } },
      response: { status: 200 },
    });
    await json(value.server, `/api/v1/admin/entries/${entryId}/draft`, {
      body: JSON.stringify({
        blocks: [],
        expectedRevision: 2,
        fields: { publishedAt: "2026-09-24" },
        slug: "first",
        title: "Draft-only title",
      }),
      headers: { "content-type": "application/json" },
      method: "PUT",
    });
    expect(
      stringField(
        objectField(
          (await json(value.server, "/api/v1/public/collections/posts/first")).body,
          "entry",
        ),
        "title",
      ),
    ).toBe("Published title");
    const buildToken = await value.runtime.security.createBuildToken({
      name: "integration-build",
      now: unixMilliseconds(Date.now()),
    });
    const buildExport = await readCompleteBuildExport(
      fetch,
      String(value.server.url),
      buildToken.token,
    );
    const etag = buildExport.etag;
    expect(etag).not.toBeNull();
    expect(buildExport.export.formatVersion).toBe(2);
    for (const source of [...buildExport.export.entries, ...buildExport.export.globals]) {
      expect(source.internalLinks).toEqual([]);
    }
    expect(
      (
        await json(value.server, "/api/v1/public/build-export", {
          headers: { authorization: `Bearer ${buildToken.token}`, "if-none-match": etag },
        })
      ).response.status,
    ).toBe(304);
    const weakTag = `W/${etag}`;
    const headers = { authorization: `Bearer ${buildToken.token}`, "if-none-match": weakTag };
    const unchanged = await json(value.server, "/api/v1/public/build-export", { headers });
    expect(unchanged.response.status).toBe(304);
    expect(unchanged.response.headers.get("etag")).toBe(etag);
    expect(unchanged.body).toBeUndefined();
    expect(
      (
        await json(value.server, "/api/v1/public/build-export", {
          headers: { "if-none-match": weakTag },
        })
      ).response.status,
    ).toBe(401);
    for (const tag of ["*", 'W/"bad"', '"1", "2"', '"9007199254740992"'])
      expect(
        (
          await json(value.server, "/api/v1/public/build-export", {
            headers: { ...headers, "if-none-match": tag },
          })
        ).response.status,
      ).toBe(422);
    const weakMutation = await json(value.server, `/api/v1/admin/entries/${entryId}/publish`, {
      body: JSON.stringify({ expectedRevision: 3 }),
      headers: { "content-type": "application/json", "if-match": 'W/"3"' },
      method: "POST",
    });
    expect(weakMutation.response.status).toBe(422);
    expect(
      (
        await json(value.server, `/api/v1/admin/entries/${entryId}/publish`, {
          body: JSON.stringify({ expectedRevision: 3 }),
          headers: { "content-type": "application/json" },
          method: "POST",
        })
      ).response.status,
    ).toBe(200);
    const changed = await readCompleteBuildExport(
      fetch,
      String(value.server.url),
      buildToken.token,
      {
        headers: { "if-none-match": weakTag },
      },
    );
    expect(changed.export.version).toBe(buildExport.export.version + 1);
    expect(changed.etag).toBe(`"${changed.export.version}"`);
    expect(changed.export.entries.find((entry) => entry.id === entryId)?.title).toBe(
      "Draft-only title",
    );
    expect((await json(value.server, "/health/ready")).response.status).toBe(200);
  } finally {
    await value.close();
  }
});

test("media metadata edits of published media change the export ETag and dictionary", async () => {
  const value = await fixture();
  try {
    await value.runtime.repository.createMedia({
      createdAt: unixMilliseconds(1),
      createdBy: admin.id,
      filename: "office.png",
      height: 900,
      id: mediaId("office-media"),
      mimeType: "image/png",
      size: 1,
      storageKey: "media/office-media",
      width: 1600,
    });
    const created = await json(value.server, "/api/v1/admin/models/posts/entries", {
      body: JSON.stringify({
        blocks: [
          {
            data: { media: "office-media" },
            key: "01J00000000000000000000001",
            position: 1024,
            schemaVersion: 4,
            type: "image",
          },
        ],
        fields: { publishedAt: "2026-09-24" },
        slug: "described",
        title: "Described",
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(created.response.status).toBe(201);
    expect(
      (
        await json(
          value.server,
          `/api/v1/admin/entries/${stringField(created.body, "id")}/publish`,
          {
            body: JSON.stringify({ expectedRevision: 1 }),
            headers: { "content-type": "application/json" },
            method: "POST",
          },
        )
      ).response.status,
    ).toBe(200);
    const buildToken = await value.runtime.security.createBuildToken({
      name: "metadata-build",
      now: unixMilliseconds(Date.now()),
    });
    const before = await readCompleteBuildExport(fetch, String(value.server.url), buildToken.token);
    expect(before.export.media["office-media"]).toEqual({
      alt: null,
      caption: null,
      focalPoint: null,
      height: 900,
      id: mediaId("office-media"),
      mimeType: "image/png",
      url: "https://public.lace.test/api/v1/public/media/office-media",
      width: 1600,
    });
    const detail = await json(value.server, "/api/v1/admin/media/office-media");
    const mediaEtag = detail.response.headers.get("etag");
    if (mediaEtag === null) throw new Error("Missing media ETag");
    const patched = await json(value.server, "/api/v1/admin/media/office-media", {
      body: JSON.stringify({ alt: "Office", focalPoint: { x: 0.25, y: 0.4 } }),
      headers: {
        "content-type": "application/json",
        "if-match": mediaEtag,
      },
      method: "PATCH",
    });
    expect(patched.response.status).toBe(200);
    const after = await readCompleteBuildExport(fetch, String(value.server.url), buildToken.token, {
      headers: { "if-none-match": before.etag },
    });
    expect(after.etag).not.toBe(before.etag);
    expect(after.export.media["office-media"]).toMatchObject({
      alt: "Office",
      focalPoint: { x: 0.25, y: 0.4 },
    });
  } finally {
    await value.close();
  }
});

test("keeps production composition anonymous even when a request asks for a test actor", async () => {
  const value = await fixture({ actors: anonymousActorResolver });
  try {
    expect(
      await json(value.server, "/api/v1/admin/content-models", {
        headers: { "x-lace-test-actor": "admin" },
      }),
    ).toMatchObject({
      body: { error: { code: "AUTHENTICATION_REQUIRED" } },
      response: { status: 401 },
    });
  } finally {
    await value.close();
  }
});

test("processes queued media deletion outside the HTTP request", async () => {
  const value = await fixture();
  try {
    await value.runtime.repository.createMedia({
      createdAt: unixMilliseconds(1),
      createdBy: admin.id,
      filename: "queued.png",
      height: 1,
      id: mediaId("queued-media"),
      mimeType: "image/png",
      size: 1,
      storageKey: "media/queued-media",
      width: 1,
    });
    await value.runtime.repository.markForDeletion({
      events: [
        {
          type: "media.delete.requested",
          requestedAt: 2,
          payload: { mediaId: "queued-media", requestedBy: admin.id },
        },
      ],
      mediaId: mediaId("queued-media"),
      requestedAt: unixMilliseconds(2),
      requestedBy: admin,
    });
    await value.runtime.deletionDispatcher.runOnce();
    expect(value.storage.deletedKeys).toEqual(["media/queued-media"]);
    expect(await value.runtime.repository.loadMedia("queued-media")).toBeNull();
  } finally {
    await value.close();
  }
});

test("preflights object storage before binding a Node listener", async () => {
  const storage: import("@lacecms/application").ObjectStorage & { assertReady(): Promise<void> } = {
    assertReady: async () => {
      throw new Error("bucket unavailable");
    },
    createReadUrl: async () => "memory-object://media",
    delete: async () => {},
    get: async () => null,
    put: async (input) => ({ contentType: input.contentType, key: input.key, size: 0 }),
  };
  const { runtime, settings, close } = await openNodeTestRuntime(platform, {
    config: await loadProjectConfig(),
    actor: null,
    runtimeDefaults: true,
    settings: runtimeEnvironment,
    storage,
  });
  await expect(startNodeServer({ runtime, settings: { ...settings, port: 0 } })).rejects.toThrow(
    "bucket unavailable",
  );
  await close();
});

test("routes frontend requests to same-origin development upstreams without proxying API paths", async () => {
  const requests: { body: string; path: string | undefined }[] = [];
  const upstream = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({ body: Buffer.concat(chunks).toString("utf8"), path: request.url });
      response.end("upstream");
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  const origin = `http://127.0.0.1:${address.port}`;
  const settings = parseNodeRuntimeSettings({
    ...minioTestEnvironment,
    LACE_ADMIN_DEV_ORIGIN: origin,
    LACE_DATABASE_PATH: "/tmp/lace.sqlite",
    LACE_AUTH_SECRET: "test-auth-secret-that-is-long-enough-for-better-auth",
    LACE_PUBLIC_BASE_URL: "https://public.lace.test/",
    LACE_SITE_DEV_ORIGIN: origin,
    LACE_PREVIEW_ORIGIN: "https://preview.lace.test/",
  });
  const gateway = createNodeDevelopmentGateway(async () => new Response("local"), settings);
  try {
    expect(await (await gateway(new Request("http://lace.test/api/v1/openapi.json"))).text()).toBe(
      "local",
    );
    expect(
      await (await gateway(new Request("http://lace.test/admin/content?view=list"))).text(),
    ).toBe("upstream");
    expect(
      await (
        await gateway(
          new Request("http://lace.test/admin/draft", { body: "draft", method: "POST" }),
        )
      ).text(),
    ).toBe("upstream");
    for (const path of ["/", "/admin/", "/access/start", "/p/sample/index.html"]) {
      expect(
        await (await gateway(new Request(`https://preview.lace.test:4443${path}`))).text(),
      ).toBe("local");
    }
    const mismatch = await gateway(
      new Request("https://public.lace.test/", { headers: { host: "preview.lace.test" } }),
    );
    expect(mismatch.status).toBe(404);
    expect(requests).toEqual([
      { body: "", path: "/admin/content?view=list" },
      { body: "draft", path: "/admin/draft" },
    ]);
    const unavailable = createNodeDevelopmentGateway(async () => new Response("local"), {
      ...settings,
      siteDevOrigin: new URL("http://127.0.0.1:1"),
    });
    expect((await unavailable(new Request("http://lace.test/"))).status).toBe(502);
  } finally {
    await new Promise<void>((resolve, reject) =>
      upstream.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("forwards frontend development upgrades and closes connections on gateway shutdown", async () => {
  const upstream = createServer();
  let upgradeRequests = 0;
  let upgradedSocket: import("node:stream").Duplex | undefined;
  upstream.on("upgrade", (request, socket) => {
    upgradeRequests += 1;
    upgradedSocket = socket;
    expect(request.url).toBe("/admin/@vite/client?token=test");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamAddress = upstream.address();
  if (!upstreamAddress || typeof upstreamAddress === "string")
    throw new Error("Expected TCP address");
  const upstreamOrigin = `http://127.0.0.1:${upstreamAddress.port}`;
  const settings = parseNodeRuntimeSettings({
    ...minioTestEnvironment,
    LACE_ADMIN_DEV_ORIGIN: upstreamOrigin,
    LACE_DATABASE_PATH: "/tmp/lace.sqlite",
    LACE_AUTH_SECRET: "test-auth-secret-that-is-long-enough-for-better-auth",
    LACE_PUBLIC_BASE_URL: "https://public.lace.test/",
    LACE_SITE_DEV_ORIGIN: upstreamOrigin,
    LACE_PREVIEW_ORIGIN: "https://preview.lace.test/",
  });
  const gateway = createServer((request, response) => response.end("local"));
  gateway.on("upgrade", (request, socket, head) =>
    proxyNodeDevelopmentUpgrade(request, socket, head, settings),
  );
  await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  const gatewayAddress = gateway.address();
  if (!gatewayAddress || typeof gatewayAddress === "string")
    throw new Error("Expected TCP address");
  const client = connect(gatewayAddress.port, "127.0.0.1");
  try {
    const opened = new Promise((resolve, reject) => {
      let response = "";
      client.on("data", (chunk) => {
        response += chunk;
        if (response.includes("\r\n\r\n")) resolve(response);
      });
      client.once("error", reject);
    });
    client.write(
      "GET /admin/@vite/client?token=test HTTP/1.1\r\nHost: lace.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: test\r\nSec-WebSocket-Version: 13\r\n\r\n",
    );
    await expect(opened).resolves.toContain("101 Switching Protocols");
    const preview = connect(gatewayAddress.port, "127.0.0.1");
    preview.write(
      "GET /admin/@vite/client?token=test HTTP/1.1\r\nHost: preview.lace.test:4443\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );
    await new Promise<void>((resolve, reject) => {
      preview.once("close", () => resolve());
      preview.once("error", reject);
    });
    expect(upgradeRequests).toBe(1);
  } finally {
    const clientClosed = new Promise<void>((resolve) => client.once("close", resolve));
    client.destroy();
    await clientClosed;
    upgradedSocket?.destroy();
    gateway.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      gateway.close((error) => (error ? reject(error) : resolve())),
    );
    await new Promise<void>((resolve, reject) =>
      upstream.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("anonymous browser setup state survives bootstrap and stale clients stay closed", async () => {
  const value = await fixture({ actors: anonymousActorResolver });
  try {
    for (let i = 0; i < 8; i += 1) {
      const state = await json(value.server, "/api/v1/setup/state");
      expect(state.response.status).toBe(200);
      expect(state.response.headers.get("cache-control")).toBe("no-store");
      expect(state.body).toEqual({ setupComplete: false });
    }
    expect((await json(value.server, "/api/auth/get-session")).response.status).toBe(200);
    const setup = await value.runtime.security.createSetupToken();
    const init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "browser@lace.test",
        password: "correct horse battery staple",
        token: setup.token,
      }),
    };
    expect((await json(value.server, "/api/v1/setup/admin", init)).response.status).toBe(201);
    const login = await json(value.server, "/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        origin: "https://public.lace.test",
        "content-type": "application/json",
        "x-lace-client-address": "forged-transport-identity",
      },
      body: JSON.stringify({
        email: "browser@lace.test",
        password: "correct horse battery staple",
      }),
    });
    expect(login.response.status).toBe(200);
    const cookie = login.response.headers.getSetCookie()[0]!.split(";")[0]!;
    const session = await json(value.server, "/api/auth/get-session", { headers: { cookie } });
    expect(session.response.status).toBe(200);
    expect(stringField(objectField(session.body, "user"), "email")).toBe("browser@lace.test");
    expect(stringField(objectField(session.body, "user"), "role")).toBe("admin");

    const stale = await Promise.all([
      json(value.server, "/api/v1/setup/admin", init),
      json(value.server, "/api/v1/setup/admin", init),
    ]);
    expect(stale.map((result) => result.response.status)).toEqual([404, 404]);
    expect((await json(value.server, "/api/v1/setup/state")).body).toEqual({ setupComplete: true });
    expect((await value.runtime.security.listUsers({ limit: 50 })).items).toHaveLength(1);
    expect((await json(value.server, "/api/v1/admin/users")).response.status).toBe(401);
  } finally {
    await value.close();
  }
});

test("development gateway keeps MCP discovery and child paths local without frontend upgrades", async () => {
  const paths = [
    "/mcp",
    "/mcp/unknown",
    "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-protected-resource/mcp/unknown",
    "/.well-known/oauth-authorization-server/api/auth",
    "/api/auth/.well-known/oauth-authorization-server",
    "/api/auth/oauth2/register",
  ];
  const calls: Request[] = [];
  const settings = parseNodeRuntimeSettings({
    ...minioTestEnvironment,
    ...runtimeEnvironment,
    LACE_DATABASE_PATH: "/tmp/lace.sqlite",
    LACE_ADMIN_DEV_ORIGIN: "http://127.0.0.1:1",
    LACE_SITE_DEV_ORIGIN: "http://127.0.0.1:1",
  });
  const gateway = createNodeDevelopmentGateway(async (request) => {
    calls.push(request);
    return new Response("local-disabled", { status: 404 });
  }, settings);
  for (const path of paths) {
    const request = new Request(`http://127.0.0.1:54321${path}`, {
      headers: { authorization: "Bearer disposable" },
    });
    const response = await gateway(request);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("local-disabled");
    expect(calls.at(-1)).toBe(request);
    const socket = new Socket();
    const destroy = vi.spyOn(socket, "destroy");
    const requestMessage = new IncomingMessage(socket);
    requestMessage.url = path;
    proxyNodeDevelopmentUpgrade(requestMessage, socket, Buffer.alloc(0), settings);
    expect(destroy).toHaveBeenCalled();
  }
});

test("Node server start runs operations maintenance and purges expired idempotency records", async () => {
  const harness = await openNodeTestRuntime(platform, {
    config: await loadProjectConfig(),
    runtimeDefaults: true,
    settings: runtimeEnvironment,
    storage: {
      createReadUrl: async () => "memory-object://media",
      delete: async () => {},
      get: async () => null,
      put: async (input) => ({ contentType: input.contentType, key: input.key, size: 0 }),
    },
  });
  const { runtime } = harness;
  const now = Date.now();
  const insert = runtime.database.connection.prepare(
    "insert into idempotency_records (scope,key,request_hash,response_json,created_at,expires_at) values ('publication:e:a',?,'h','{}',1,?)",
  );
  insert.run("old", now - 1);
  insert.run("live", now + 86_400_000);
  const server = await startNodeServer({ runtime, settings: { ...harness.settings, port: 0 } });
  try {
    expect(
      runtime.database.connection
        .prepare("select key from idempotency_records")
        .all()
        .map((row) => stringField(row, "key")),
    ).toEqual(["live"]);
  } finally {
    await server.close();
    await harness.close();
  }
});

test("only development polls after startup checks and waits for active work before SQLite close", async () => {
  const h = await openNodeTestRuntime(platform, {
    config: await loadProjectConfig(),
    settings: { LACE_SCHEDULE_PROCESSING_ENABLED: "true" },
  });
  const settings = { ...h.settings, port: 0 };
  const ready = Promise.withResolvers<void>();
  const active = Promise.withResolvers<"skipped">();
  const pollPublicationSchedule = vi.fn(() => active.promise);
  const runtime = { ...h.runtime, verifyStorage: () => ready.promise, pollPublicationSchedule };
  const starting = startNodeServer({ developmentGateway: true, runtime, settings });
  expect(pollPublicationSchedule).not.toHaveBeenCalled();
  ready.resolve();
  const server = await starting;
  expect(pollPublicationSchedule).toHaveBeenCalledTimes(1);
  const closed = vi.fn();
  const stopping = server.close().then(closed);
  await new Promise((resolve) => setImmediate(resolve));
  expect(closed).not.toHaveBeenCalled();
  expect(runtime.database.connection.open).toBe(true);
  active.resolve("skipped");
  await stopping;
  const api = await startNodeServer({ dispatchMediaDeletions: false, runtime, settings });
  await api.close();
  expect(pollPublicationSchedule).toHaveBeenCalledTimes(1);
});
