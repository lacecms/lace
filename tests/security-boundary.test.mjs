import { afterEach, expect, test, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import config from "../lace.config.ts";
import { assertSecretFree } from "../scripts/consumer-security.mjs";
import { png } from "./support/cross-runtime-fixture.mjs";
import {
  applyPreparedConfigurationSynchronization,
  prepareConfigurationSynchronization,
} from "../packages/application/dist/index.js";
import {
  createNodeRuntime,
  migrateNodeDatabase,
  parseNodeRuntimeSettings,
} from "../packages/platform-node/dist/index.js";
import { createCloudflareWorker } from "../packages/platform-cloudflare/dist/index.js";
import { createUserByInvitation } from "../packages/test-utils/dist/index.js";
import { openLocalCloudflare } from "../packages/platform-cloudflare/src/test-support/d1-test-harness.ts";

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const origin = "https://security.lace.test";
const password = "Security-local-password-Security!";

async function open(kind, options = {}) {
  const base = options.origin ?? origin;
  const production = options.production ?? true;
  let runtime, call, rows, query, sql;
  if (kind === "node") {
    vi.stubEnv("NODE_ENV", production ? "production" : "development");
    const directory = await mkdtemp(join(tmpdir(), "lace-security-auth-"));
    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    const path = join(directory, "lace.sqlite");
    migrateNodeDatabase(path);
    runtime = createNodeRuntime({
      config,
      logger: options.logger ?? { log() {} },
      storage: {
        async put(input) {
          if (options.storageFault) throw new Error(options.storageFault);
          let size = 0;
          for await (const part of input.body) size += part.length;
          return { key: input.key, contentType: input.contentType, size };
        },
        get() {},
        delete() {},
        createReadUrl() {},
      },
      settings: parseNodeRuntimeSettings({
        LACE_DATABASE_PATH: path,
        LACE_AUTH_SECRET: options.secret ?? "local-security-auth-secret-at-least-32-characters",
        LACE_PUBLIC_BASE_URL: base,
        LACE_MINIO_ACCESS_KEY: "local",
        LACE_MINIO_SECRET_KEY: "local",
        LACE_MINIO_BUCKET: "lace-local",
        LACE_MINIO_ENDPOINT: "http://localhost:9000",
        LACE_MINIO_REGION: "us-east-1",
        LACE_MINIO_TIMEOUT_MS: "1000",
        LACE_TRUSTED_PROXY_CIDRS: "10.0.0.0/8",
        LACE_MCP_ENABLED: options.mcpEnabled ? "true" : "false",
      }),
    });
    cleanups.push(() => runtime.close());
    call = (request, ip) => {
      runtime.setRequestPeer(request, ip);
      return runtime.app.fetch(request);
    };
    query = (statement) => runtime.database.connection.prepare(statement).all();
    sql = (statement, ...values) => runtime.database.connection.prepare(statement).run(...values);
    rows = () => query("select * from rate_limit_buckets");
  } else {
    const local = await openLocalCloudflare();
    cleanups.push(local.dispose);
    const pending = [];
    const worker = createCloudflareWorker({
      config,
      logger: options.logger ?? { log() {} },
      postCommitBuildDelayMs: 0,
    });
    cleanups.push(async () => Promise.all(pending));
    const env = {
      DB: local.database,
      MEDIA: options.storageFault
        ? new Proxy(local.bucket, {
            get(target, key) {
              if (key === "put")
                return async () => {
                  throw new Error(options.storageFault);
                };
              const value = Reflect.get(target, key);
              return typeof value === "function" ? value.bind(target) : value;
            },
          })
        : local.bucket,
      LACE_ENVIRONMENT: production ? "production" : "development",
      LACE_AUTH_SECRET: options.secret ?? "local-security-auth-secret-at-least-32-characters",
      LACE_PUBLIC_BASE_URL: base,
      LACE_MCP_ENABLED: options.mcpEnabled ? "true" : "false",
    };
    runtime = worker.runtime(env);
    call = (request, ip) => {
      request.headers.set("cf-connecting-ip", ip);
      return worker.fetch(request, env, {
        waitUntil(promise) {
          pending.push(promise);
        },
      });
    };
    query = async (statement) => (await local.database.prepare(statement).all()).results;
    sql = (statement, ...values) =>
      local.database
        .prepare(statement)
        .bind(...values)
        .run();
    rows = () => query("select * from rate_limit_buckets");
  }
  const prepared = await prepareConfigurationSynchronization({
    models: config.runtime.content,
    state: runtime.repository,
  });
  let id = 0;
  await applyPreparedConfigurationSynchronization({
    clock: { now: () => 100 },
    ids: { next: () => `sync-${++id}` },
    models: config.runtime.content,
    prepared,
    target: runtime.repository,
  });
  return { runtime, call, rows, query, sql };
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: protected list continuations use the same contract and keep session boundaries`, async () => {
    const fixture = await open(kind, { mcpEnabled: true });
    const setup = await fixture.runtime.security.createSetupToken();
    const { user } = await fixture.runtime.security.bootstrap({
      email: "admin@lace.test",
      password,
      token: setup.token,
    });
    const viewer = await createUserByInvitation(fixture.runtime.security, {
      email: "viewer@lace.test",
      invitedBy: user.id,
      now: Date.now(),
      password,
      role: "viewer",
    });
    const peer = (index) => `198.51.100.${kind === "node" ? 150 + index : 160 + index}`;
    async function session(email, index) {
      const login = await fixture.call(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        }),
        peer(index),
      );
      expect(login.status).toBe(200);
      return login.headers.getSetCookie()[0].split(";")[0];
    }
    const adminCookie = await session(user.email, 1);
    const viewerCookie = await session(viewer.email, 2);
    const get = (path, cookie) =>
      fixture.call(
        new Request(`${origin}/api/v1/${path}`, {
          headers: { origin, ...(cookie === undefined ? {} : { cookie }) },
        }),
        peer(3),
      );
    const [home] = await fixture.query("select id from content_entries where model_key = 'home'");
    const entry = await get(`admin/entries/${home.id}`, viewerCookie);
    expect(entry.status).toBe(200);
    expect(entry.headers.get("cache-control")).toBe("no-store");
    expect(entry.headers.get("etag")).toBe(`"${(await entry.json()).draft.revision}"`);
    const users = await (await get("admin/users?limit=1", adminCookie)).json();
    expect(users).toMatchObject({ items: [{ id: user.id }], total: 2, disabledCount: 0 });
    const userQuery = `admin/users?limit=2&after=${encodeURIComponent(users.nextCursor)}`;
    expect((await get(userQuery)).status).toBe(401);
    expect((await get(userQuery, viewerCookie)).status).toBe(403);
    expect(await (await get(userQuery, adminCookie)).json()).toMatchObject({
      items: [{ id: viewer.id }],
      total: 2,
    });
    const wrongList = await get(
      `admin/invitations?after=${encodeURIComponent(users.nextCursor)}`,
      adminCookie,
    );
    expect(wrongList.status).toBe(422);
    const cursorFailure = await wrongList.json();
    expect(cursorFailure.error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { issues: [{ path: "/after" }] },
    });
    for (const value of ["", "raw-oauth-grant-id", "x".repeat(4097)]) {
      const invalid = await get(`admin/site-builds?after=${value}`, viewerCookie);
      expect(invalid.status).toBe(422);
      expect(await invalid.json()).toEqual(cursorFailure);
    }
    await fixture.sql(
      "insert into oauth_clients (id, client_id, name, redirect_uris) values ('paged-client', 'paged-client', 'Assistant', '[]')",
    );
    for (const [id, owner] of [
      ["admin-first", user.id],
      ["admin-last", user.id],
      ["viewer-only", viewer.id],
    ]) {
      await fixture.sql(
        "insert into oauth_grants (id, user_id, client_id, resource, scopes_json, user_generation, created_at, expires_at) values (?, ?, 'paged-client', '/mcp', '[]', 0, 1, 2)",
        id,
        owner,
      );
    }
    const first = await (await get("account/mcp-connections?limit=1", adminCookie)).json();
    expect(first).toMatchObject({ items: [{ id: "admin-first" }], nextCursor: expect.any(String) });
    const next = `account/mcp-connections?after=${encodeURIComponent(first.nextCursor)}`;
    const tail = await get(next, adminCookie);
    expect(tail.status).toBe(200);
    const page = await tail.json();
    expect(page.items).toMatchObject([{ id: "admin-last" }]);
    expect(page).not.toHaveProperty("nextCursor");
    const foreign = await get(next, viewerCookie);
    expect(foreign.status).toBe(422);
    expect(await foreign.json()).toEqual(cursorFailure);
  }, 30000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: spoofed auth identity cannot reset limits and clients stay independent`, async () => {
    const fixture = await open(kind);
    const invoke = (peer, suffix) =>
      fixture.call(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin,
            "x-forwarded-for": `192.0.2.${suffix}`,
            "x-lace-client-address": `192.0.2.${suffix}`,
          },
          body: JSON.stringify({ email: "absent@lace.test", password }),
        }),
        peer,
      );
    let blocked;
    for (let index = 1; index <= 11; index++) blocked = await invoke("198.51.100.1", index);
    expect(blocked.status).toBe(429);
    expect(
      Number(blocked.headers.get("retry-after") ?? blocked.headers.get("x-retry-after")),
    ).toBeGreaterThan(0);
    expect((await invoke("198.51.100.2", 1)).status).not.toBe(429);
    const persisted = JSON.stringify(await fixture.rows());
    expect(persisted).not.toContain("198.51.100.");
    expect(persisted).not.toContain("absent@lace.test");
  }, 30000);

  test(`${kind}: validated actors have separate token limits despite shared IP`, async () => {
    const fixture = await open(kind);
    const client = kind === "node" ? "198.51.100.3" : "198.51.100.4";
    const setup = await fixture.runtime.security.createSetupToken();
    const first = await fixture.runtime.security.bootstrap({
      email: "first@lace.test",
      password,
      token: setup.token,
    });
    const second = await createUserByInvitation(fixture.runtime.security, {
      email: "second@lace.test",
      invitedBy: first.user.id,
      now: Date.now(),
      password,
      role: "admin",
    });
    async function session(email) {
      const result = await fixture.call(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        }),
        client,
      );
      expect(result.status).toBe(200);
      return result.headers.getSetCookie()[0].split(";")[0];
    }
    const cookies = [await session(first.user.email), await session(second.email)];
    // Both request sequences must stay in a single fixed rate-limit window.
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    async function issue(cookie, index) {
      return fixture.call(
        new Request(`${origin}/api/v1/admin/api-tokens`, {
          method: "POST",
          headers: {
            cookie,
            origin,
            "content-type": "application/json",
            "x-forwarded-for": `192.0.2.${index}`,
          },
          body: JSON.stringify({ name: `local-${index}` }),
        }),
        client,
      );
    }
    for (let index = 1; index <= 20; index++)
      expect((await issue(cookies[0], index)).status).toBe(201);
    expect((await issue(cookies[0], 21)).status).toBe(429);
    expect((await issue(cookies[1], 1)).status).toBe(201);
    async function upload(cookie, index) {
      return fixture.call(
        new Request(`${origin}/api/v1/admin/media`, {
          method: "POST",
          headers: {
            cookie,
            origin,
            "content-type": "application/json",
            "x-forwarded-for": `192.0.2.${index}`,
          },
          body: "{}",
        }),
        client,
      );
    }
    for (let index = 1; index <= 30; index++)
      expect((await upload(cookies[0], index)).status).not.toBe(429);
    expect((await upload(cookies[0], 31)).status).toBe(429);
    expect((await upload(cookies[1], 1)).status).not.toBe(429);
  }, 30000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: invitation, reset and session flows keep their limits and boundaries`, async () => {
    const f = await open(kind);
    const base = kind === "node" ? 20 : 40;
    const peer = (offset) => `198.51.100.${base + offset}`;
    const invoke = (path, { cookie, json, method, client = peer(0) } = {}) =>
      f.call(
        new Request(origin + path, {
          method: method ?? (json === undefined ? "GET" : "POST"),
          headers: {
            origin,
            ...(cookie ? { cookie } : {}),
            ...(json === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(json === undefined ? {} : { body: JSON.stringify(json) }),
        }),
        client,
      );
    const signIn = async (email, secret, client) => {
      const response = await invoke("/api/auth/sign-in/email", {
        client,
        json: { email, password: secret },
      });
      expect(response.status).toBe(200);
      return response.headers.getSetCookie()[0].split(";")[0];
    };
    const setup = await f.runtime.security.createSetupToken();
    expect(await (await invoke("/api/v1/setup/state")).json()).toEqual({ setupComplete: false });
    const setupResponse = await invoke("/api/v1/setup/admin", {
      json: { email: "flow-admin@lace.test", password, token: setup.token },
    });
    expect(setupResponse.status).toBe(201);
    const admin = await setupResponse.json();
    expect(admin.role).toBe("admin");
    expect(await (await invoke("/api/v1/setup/state")).json()).toEqual({ setupComplete: true });
    const adminCookie = await signIn(admin.email, password, peer(1));
    const settings = await invoke("/api/v1/admin/settings/status", { cookie: adminCookie });
    expect(settings.status).toBe(200);
    expect(await settings.json()).toMatchObject({
      configuredModels: config.content.length,
      email: { provider: "none" },
      mcp: { enabled: false, endpoint: `${origin}/mcp` },
    });

    const importResponse = await invoke("/api/v1/admin/import-tokens", {
      cookie: adminCookie,
      json: { name: "Import", expiresInDays: 1 },
    });
    expect(importResponse.status).toBe(201);
    const issuedImport = await importResponse.json();
    expect(issuedImport.createdBy.id).toBe(admin.id);
    const listImports = await invoke("/api/v1/admin/import-tokens", { cookie: adminCookie });
    expect(listImports.status).toBe(200);
    expect(JSON.stringify(await listImports.json())).not.toContain(issuedImport.token);
    const revokeImport = () =>
      invoke(`/api/v1/admin/import-tokens/${issuedImport.id}`, {
        cookie: adminCookie,
        method: "DELETE",
      });
    const revoked = await revokeImport();
    expect(revoked.status).toBe(200);
    const revokedImport = await revoked.json();
    expect(revokedImport).toMatchObject({ id: issuedImport.id, revokedAt: expect.any(String) });
    expect(revokedImport).not.toHaveProperty("token");
    expect(await (await revokeImport()).json()).toEqual(revokedImport);

    const invited = await invoke("/api/v1/admin/invitations", {
      cookie: adminCookie,
      json: { email: "Invitee@lace.test", role: "editor" },
    });
    expect(invited.status).toBe(201);
    const issued = await invited.json();
    expect(issued.delivery).toEqual({ reason: "not_configured", status: "failed" });
    const token = issued.link.split("#token=")[1];
    expect(issued.link).toBe(`${origin}/admin/accept-invite#token=${token}`);
    expect(JSON.stringify(await f.query("select * from invitations"))).not.toContain(token);
    const listed = await (
      await invoke("/api/v1/admin/invitations", { cookie: adminCookie })
    ).json();
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(
      (await invoke("/api/v1/invitations/accept", { client: peer(2), json: { password, token } }))
        .status,
    ).toBe(201);
    const reused = await invoke("/api/v1/invitations/accept", {
      client: peer(2),
      json: { password, token },
    });
    expect(reused.status).toBe(410);
    expect((await reused.json()).error.code).toBe("INVITATION_INVALID");

    const first = await signIn("invitee@lace.test", password, peer(3));
    const deniedSettings = await invoke("/api/v1/admin/settings/status", { cookie: first });
    expect(deniedSettings.status).toBe(403);
    expect((await deniedSettings.json()).error.code).toBe("AUTHORIZATION_DENIED");
    const second = await signIn("invitee@lace.test", password, peer(3));
    const sessions = await (await invoke("/api/v1/account/sessions", { cookie: first })).json();
    expect(sessions.items).toHaveLength(2);
    expect(sessions.items.filter((item) => item.current)).toHaveLength(1);
    expect(JSON.stringify(sessions)).not.toMatch(/198\.51\.100|token/iu);
    const changed = await invoke("/api/v1/account/password", {
      cookie: first,
      json: {
        currentPassword: password,
        newPassword: `${password}-changed`,
        signOutOtherSessions: true,
      },
    });
    expect(await changed.json()).toEqual({ revoked: 1 });
    expect((await invoke("/api/v1/admin/session", { cookie: second })).status).toBe(401);
    expect((await invoke("/api/v1/admin/session", { cookie: first })).status).toBe(200);

    for (let index = 0; index < 3; index += 1)
      expect(
        (
          await invoke("/api/v1/password-reset/request", {
            client: peer(4),
            json: { email: "INVITEE@lace.test" },
          })
        ).status,
      ).toBe(202);
    const limited = await invoke("/api/v1/password-reset/request", {
      client: peer(5),
      json: { email: "invitee@lace.test" },
    });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(
      (
        await invoke("/api/v1/password-reset/request", {
          client: peer(5),
          json: { email: "nobody@lace.test" },
        })
      ).status,
    ).toBe(202);
    const persisted = JSON.stringify(await f.rows());
    expect(persisted).not.toContain("invitee@lace.test");
    expect(persisted).not.toContain("198.51.100.");

    const users = await (await invoke("/api/v1/admin/users", { cookie: adminCookie })).json();
    const invitee = users.items.find((item) => item.email === "invitee@lace.test");
    expect(invitee.role).toBe("editor");
    const reset = await (
      await invoke(`/api/v1/admin/users/${invitee.id}/password-reset`, {
        cookie: adminCookie,
        json: {},
      })
    ).json();
    expect(reset.link).toMatch(/\/admin\/reset-password#token=/u);
    const resetToken = reset.link.split("#token=")[1];
    expect(
      (
        await invoke("/api/v1/password-reset/confirm", {
          client: peer(6),
          json: { password: `${password}-reset`, token: resetToken },
        })
      ).status,
    ).toBe(204);
    expect((await invoke("/api/v1/admin/session", { cookie: first })).status).toBe(401);
    await signIn("invitee@lace.test", `${password}-reset`, peer(7));

    // Two invite-limited operations so far; the per-administrator limit is 20 per hour.
    for (let index = 0; index < 18; index += 1)
      expect(
        (
          await invoke("/api/v1/admin/invitations", {
            cookie: adminCookie,
            json: { email: `bulk-${index}@lace.test`, role: "viewer" },
          })
        ).status,
      ).toBe(201);
    const exhausted = await invoke("/api/v1/admin/invitations", {
      cookie: adminCookie,
      json: { email: "bulk-last@lace.test", role: "viewer" },
    });
    expect(exhausted.status).toBe(429);
    expect((await f.runtime.security.listInvitations({ limit: 50 })).items.length).toBe(18);

    const guesses = [];
    for (let index = 0; index < 11; index += 1)
      guesses.push(
        (
          await invoke("/api/v1/invitations/inspect", {
            client: peer(8),
            json: { token: "A".repeat(43) },
          })
        ).status,
      );
    expect(guesses.slice(0, 10).every((status) => status === 410)).toBe(true);
    expect(guesses[10]).toBe(429);
  }, 60000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: account mutations invalidate reset links without changing the route contract`, async () => {
    const f = await open(kind);
    const peer = (offset) => `198.51.100.${(kind === "node" ? 220 : 230) + offset}`;
    const invoke = (path, { cookie, json, method = "POST", client = peer(0) } = {}) =>
      f.call(
        new Request(origin + path, {
          method,
          headers: {
            origin,
            ...(cookie ? { cookie } : {}),
            ...(json === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(json === undefined ? {} : { body: JSON.stringify(json) }),
        }),
        client,
      );
    const signIn = async (email, secret, client) => {
      const result = await invoke("/api/auth/sign-in/email", {
        client,
        json: { email, password: secret },
      });
      expect(result.status).toBe(200);
      return result.headers.getSetCookie()[0].split(";")[0];
    };
    const setup = await f.runtime.security.createSetupToken();
    const { user: admin } = await f.runtime.security.bootstrap({
      email: "admin@lace.test",
      password,
      token: setup.token,
    });
    const user = await createUserByInvitation(f.runtime.security, {
      email: "editor@lace.test",
      invitedBy: admin.id,
      now: Date.now(),
      password,
      role: "editor",
    });
    const adminCookie = await signIn(admin.email, password, peer(1));
    const editorCookie = await signIn(user.email, password, peer(2));
    const userPath = `/api/v1/admin/users/${user.id}`;
    const update = (cookie, disabled) =>
      invoke(userPath, { cookie, method: "PATCH", json: { disabled } });
    const session = (cookie) => invoke("/api/v1/admin/session", { cookie, method: "GET" });
    const request = (email) =>
      invoke("/api/v1/password-reset/request", { client: peer(3), json: { email } });
    const issue = async () => {
      const result = await invoke(`${userPath}/password-reset`, { cookie: adminCookie, json: {} });
      expect(result.status).toBe(200);
      const body = await result.json();
      expect(body).toEqual({
        delivery: { reason: "not_configured", status: "failed" },
        link: expect.stringMatching(
          /^https:\/\/security\.lace\.test\/admin\/reset-password#token=[\w-]{43}$/u,
        ),
      });
      return new URLSearchParams(new URL(body.link).hash.slice(1)).get("token");
    };
    const newPassword = `${password}-changed`;
    const recoveredPassword = `${password}-recovered`;
    const confirm = (token) =>
      invoke("/api/v1/password-reset/confirm", {
        client: peer(4),
        json: { token, password: recoveredPassword },
      });
    const expectInvalid = async (token) => {
      const result = await confirm(token);
      expect(result.status).toBe(410);
      expect(await result.json()).toMatchObject({
        error: {
          code: "RESET_INVALID",
          message: "The password reset link is invalid or has expired.",
        },
      });
    };

    const beforeChange = await issue();
    const changed = await invoke("/api/v1/account/password", {
      cookie: editorCookie,
      json: { currentPassword: password, newPassword, signOutOtherSessions: false },
    });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ revoked: 0 });
    await expectInvalid(beforeChange);
    expect((await session(editorCookie)).status).toBe(200);

    const enabled = await request(user.email);
    expect(enabled.status).toBe(202);
    const publicResponse = await enabled.text();
    const beforeDisable = await issue();
    expect((await update(editorCookie, true)).status).toBe(403);
    expect(
      (await invoke(`${userPath}/password-reset`, { cookie: editorCookie, json: {} })).status,
    ).toBe(403);
    expect((await session(editorCookie)).status).toBe(200);
    expect((await update(adminCookie, true)).status).toBe(200);
    await expectInvalid(beforeDisable);
    expect((await session(editorCookie)).status).toBe(401);
    for (const address of [user.email, "unknown@lace.test"]) {
      const response = await request(address);
      expect(response.status).toBe(202);
      expect(await response.text()).toBe(publicResponse);
    }

    expect((await update(adminCookie, false)).status).toBe(200);
    await expectInvalid(beforeDisable);
    expect((await session(editorCookie)).status).toBe(401);
    const fresh = await issue();
    expect((await confirm(fresh)).status).toBe(204);
    await expectInvalid(fresh);
    await signIn(user.email, recoveredPassword, peer(2));
  }, 60_000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: foreign-origin cookie mutation is denied without changing users`, async () => {
    const fixture = await open(kind);
    const setup = await fixture.runtime.security.createSetupToken();
    await fixture.runtime.security.bootstrap({
      email: "origin-admin@lace.test",
      password,
      token: setup.token,
    });
    const peer = kind === "node" ? "198.51.100.81" : "198.51.100.82";
    const login = await fixture.call(
      new Request(`${origin}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email: "origin-admin@lace.test", password }),
      }),
      peer,
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.getSetCookie()[0].split(";")[0];
    const before = await fixture.runtime.security.listUsers({ limit: 50 });
    const response = await fixture.call(
      new Request(`${origin}/api/v1/admin/invitations`, {
        method: "POST",
        headers: {
          origin: "https://foreign.lace.test",
          cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "forbidden@lace.test", role: "admin" }),
      }),
      peer,
    );
    expect(response.status).toBe(403);
    expect(await fixture.runtime.security.listUsers({ limit: 50 })).toEqual(before);
    expect((await fixture.runtime.security.listInvitations({ limit: 50 })).items).toEqual([]);
  }, 30000);
}

const protectedTables = [
  "user",
  "account",
  "invitations",
  "password_reset_tokens",
  "api_tokens",
  "setup_tokens",
  "installation_state",
  "content_entries",
  "content_snapshots",
  "content_blocks",
  "media",
  "content_media_references",
  "published_routes",
  "published_state",
  "outbox_events",
];
async function protectedState(fixture) {
  return Promise.all(
    protectedTables.map(async (table) => [
      table,
      await fixture.query(`select * from ${table} order by rowid`),
    ]),
  );
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: session, role, signup and browser negatives preserve all protected state`, async () => {
    const f = await open(kind);
    const peer = kind === "node" ? "198.51.100.101" : "198.51.100.102";
    const invoke = (
      path,
      { cookie, json, method = json === undefined ? "GET" : "POST", headers = {} } = {},
    ) =>
      f.call(
        new Request(origin + path, {
          method,
          headers: {
            origin,
            ...(cookie ? { cookie } : {}),
            ...(json === undefined ? {} : { "content-type": "application/json" }),
            ...headers,
          },
          ...(json === undefined ? {} : { body: JSON.stringify(json) }),
        }),
        peer,
      );
    const setup = await f.runtime.security.createSetupToken();
    const { user: admin } = await f.runtime.security.bootstrap({
      email: "matrix-admin@lace.test",
      password,
      token: setup.token,
    });
    const editor = await createUserByInvitation(f.runtime.security, {
      email: "matrix-editor@lace.test",
      invitedBy: admin.id,
      now: Date.now(),
      password,
      role: "editor",
    });
    const viewer = await createUserByInvitation(f.runtime.security, {
      email: "matrix-viewer@lace.test",
      invitedBy: admin.id,
      now: Date.now(),
      password,
      role: "viewer",
    });
    const cookies = {};
    for (const user of [admin, editor, viewer]) {
      const response = await invoke("/api/auth/sign-in/email", {
        json: { email: user.email, password },
      });
      expect(response.status).toBe(200);
      const setCookie = response.headers.getSetCookie()[0];
      expect(setCookie).toMatch(/; Secure/iu);
      expect(setCookie).toMatch(/; HttpOnly/iu);
      expect(setCookie).toMatch(/; SameSite=Lax/iu);
      cookies[user.role] = setCookie.split(";")[0];
    }
    const deny = async (path, options, status = 403) => {
      const before = await protectedState(f);
      expect((await invoke(path, options)).status).toBe(status);
      expect(await protectedState(f)).toEqual(before);
    };
    const create = { email: "denied@lace.test", role: "admin" };
    for (const requestOrigin of [
      "https://foreign.lace.test",
      "null",
      origin + "/path",
      "https://security.lace.test:444",
      "malformed",
      origin + ",https://foreign.lace.test",
    ]) {
      await deny("/api/v1/admin/invitations", {
        cookie: cookies.admin,
        json: create,
        headers: { origin: requestOrigin },
      });
    }
    const before = await protectedState(f);
    const crossSite = await f.call(
      new Request(origin + "/api/v1/admin/invitations", {
        method: "POST",
        headers: {
          cookie: cookies.admin,
          "content-type": "application/json",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify(create),
      }),
      peer,
    );
    expect(crossSite.status).toBe(403);
    expect(await protectedState(f)).toEqual(before);
    for (const cookie of [undefined, "invalid=session", cookies.editor, cookies.viewer])
      await deny(
        "/api/v1/admin/invitations",
        { cookie, json: create },
        cookie === undefined || cookie === "invalid=session" ? 401 : 403,
      );
    for (const role of ["editor", "viewer"]) {
      await deny("/api/v1/admin/api-tokens", { cookie: cookies[role], json: { name: "denied" } });
      await deny("/api/v1/admin/builds", { cookie: cookies[role], json: {} });
    }
    const [home] = await f.query("select id from content_entries where model_key = 'home'");
    await deny(`/api/v1/admin/entries/${home.id}/draft`, {
      cookie: cookies.viewer,
      method: "PUT",
      json: { expectedRevision: 1, title: "denied", fields: {}, blocks: [] },
    });
    await deny(`/api/v1/admin/entries/${home.id}/publish`, {
      cookie: cookies.editor,
      json: { expectedRevision: 1 },
    });
    await deny(`/api/v1/admin/entries/${home.id}/draft`, {
      cookie: cookies.admin,
      method: "PUT",
      headers: { origin: "https://foreign.lace.test" },
      json: { expectedRevision: 1, title: "denied", fields: {}, blocks: [] },
    });
    const upload = new FormData();
    upload.append(
      "file",
      new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
      "denied.png",
    );
    const mediaBefore = await protectedState(f);
    expect(
      (
        await f.call(
          new Request(origin + "/api/v1/admin/media", {
            method: "POST",
            headers: { origin, cookie: cookies.viewer },
            body: upload,
          }),
          peer,
        )
      ).status,
    ).toBe(403);
    expect(await protectedState(f)).toEqual(mediaBefore);
    const issued = await f.runtime.security.createBuildToken({
      name: "matrix-build",
      now: Date.now(),
    });
    await deny("/api/v1/admin/invitations", {
      json: create,
      headers: { authorization: `Bearer ${issued.token}` },
    });
    await deny(
      `/api/v1/admin/users/${admin.id}`,
      { cookie: cookies.admin, method: "PATCH", json: { disabled: true } },
      409,
    );
    // Closed enrollment must not create even provider sessions or credential rows.
    const sessions = await f.query("select * from session order by rowid");
    await deny(
      "/api/auth/sign-up/email",
      { json: { name: "Public", email: "public@lace.test", password } },
      404,
    );
    // Provider account routes are not exposed, so they cannot bypass Lace rules.
    for (const path of ["/api/auth/change-password", "/api/auth/update-user"])
      await deny(
        path,
        {
          cookie: cookies.viewer,
          json: { currentPassword: password, name: "Mallory", newPassword: `${password}-x` },
        },
        404,
      );
    await deny("/api/auth/list-sessions", { cookie: cookies.viewer }, 404);
    // User creation rejects a caller-supplied password.
    await deny(
      "/api/v1/admin/users",
      { cookie: cookies.admin, json: { email: "direct@lace.test", password, role: "viewer" } },
      422,
    );
    expect(await f.query("select * from session order by rowid")).toEqual(sessions);
    await deny("/api/auth/sign-out", {
      cookie: cookies.admin,
      json: {},
      headers: { origin: "https://foreign.lace.test" },
    });
    expect(await f.query("select * from session order by rowid")).toEqual(sessions);
    await f.runtime.security.disableUser({ userId: editor.id });
    expect(await f.query(`select id from session where user_id = '${editor.id}'`)).toEqual([]);
    await deny("/api/v1/admin/content-models", { cookie: cookies.editor }, 401);
    await f.sql(`update session set expires_at = 1 where user_id = '${viewer.id}'`);
    await deny("/api/v1/admin/content-models", { cookie: cookies.viewer }, 401);
    await f.sql(`delete from session where user_id = '${admin.id}'`);
    await deny("/api/v1/admin/invitations", { cookie: cookies.admin, json: create }, 401);
    // Origin-less non-browser requests retain their session/role authorization.
    const login = await f.call(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email: admin.email, password }),
      }),
      kind === "node" ? "198.51.100.103" : "198.51.100.104",
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.getSetCookie()[0].split(";")[0];
    const operator = await f.call(
      new Request(origin + "/api/v1/admin/invitations", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ email: "operator@lace.test", role: "viewer" }),
      }),
      peer,
    );
    expect(operator.status).toBe(201);
    expect(
      (
        await invoke("/api/v1/admin/content-models", {
          cookie,
          headers: { origin: "https://foreign.lace.test" },
        })
      ).status,
    ).toBe(200);
  }, 30000);

  for (const production of [false, true]) {
    test(`${kind}: loopback alias mutations are trusted only in development (${production})`, async () => {
      const base = "http://127.0.0.1:3456";
      const f = await open(kind, { origin: base, production });
      const peer = `198.51.100.${(kind === "node" ? 110 : 120) + Number(production)}`;
      const setup = await f.runtime.security.createSetupToken();
      await f.runtime.security.bootstrap({
        email: "alias@lace.test",
        password,
        token: setup.token,
      });
      const login = await f.call(
        new Request(base + "/api/auth/sign-in/email", {
          method: "POST",
          headers: { origin: base, "content-type": "application/json" },
          body: JSON.stringify({ email: "alias@lace.test", password }),
        }),
        peer,
      );
      expect(login.status).toBe(200);
      const cookie = login.headers.getSetCookie()[0].split(";")[0];
      const before = await protectedState(f);
      const response = await f.call(
        new Request(base + "/api/v1/admin/invitations", {
          method: "POST",
          headers: { origin: "http://localhost:3456", cookie, "content-type": "application/json" },
          body: JSON.stringify({ email: "alias-created@lace.test", role: "viewer" }),
        }),
        peer,
      );
      expect(response.status).toBe(production ? 403 : 201);
      if (production) expect(await protectedState(f)).toEqual(before);
    }, 30000);
  }
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: hostile media and content preserve published data and tokens stay digest-only`, async () => {
    const f = await open(kind);
    const peer = kind === "node" ? "198.51.100.141" : "198.51.100.142";
    const setup = await f.runtime.security.createSetupToken();
    await f.runtime.security.bootstrap({
      email: "input-admin@lace.test",
      password,
      token: setup.token,
    });
    const login = await f.call(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email: "input-admin@lace.test", password }),
      }),
      peer,
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.getSetCookie()[0].split(";")[0];
    const call = (path, method = "GET", body, headers = {}) =>
      f.call(
        new Request(origin + path, {
          method,
          headers: { cookie, origin, ...headers },
          ...(body === undefined ? {} : { body }),
        }),
        peer,
      );
    const json = (path, method, body) =>
      call(path, method, JSON.stringify(body), { "content-type": "application/json" });
    const [home] = await f.query("select id from content_entries where model_key = 'home'");
    expect(
      (await json(`/api/v1/admin/entries/${home.id}/publish`, "POST", { expectedRevision: 1 }))
        .status,
    ).toBe(200);
    const published = await (await call("/api/v1/public/pages/home")).json();
    for (const [bytes, type, status] of [
      [new Uint8Array(), "image/png", 422],
      [Buffer.from('<svg onload="alert(1)"/>'), "image/png", 422],
      [png.subarray(0, 20), "image/png", 422],
      [Buffer.concat([png, Buffer.from("<script>bad()</script>")]), "image/png", 422],
      [Buffer.alloc(10 * 1024 * 1024 + 1), "image/png", 413],
    ]) {
      const before = await protectedState(f);
      const form = new FormData();
      form.append("file", new Blob([bytes], { type }), "looks-valid.png");
      expect((await call("/api/v1/admin/media", "POST", form)).status).toBe(status);
      expect(await protectedState(f)).toEqual(before);
      expect(await (await call("/api/v1/public/pages/home")).json()).toEqual(published);
    }
    // Declared MIME and extension never establish the binary format.
    const valid = new FormData();
    valid.append("file", new Blob([png], { type: "image/jpeg" }), "../../untrusted\\photo.jpg");
    const uploaded = await call("/api/v1/admin/media", "POST", valid);
    expect(uploaded.status).toBe(201);
    const media = await uploaded.json();
    expect(media.mimeType).toBe("image/png");
    expect(media.filename).not.toMatch(/[\\/\r\n]/u);
    expect(media.storageKey).toBeUndefined();
    expect((await f.query("select storage_key from media"))[0].storage_key).not.toContain("photo");
    expect((await call(`/api/v1/public/media/${media.id}`)).status).toBe(404);
    for (const data of [
      { type: "cta", data: { heading: "X", actionLabel: "X", actionUrl: "javascript:alert(1)" } },
      {
        type: "richText",
        data: {
          content: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "X",
                    marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
                  },
                ],
              },
            ],
          },
        },
      },
      {
        type: "richText",
        data: {
          content: {
            type: "doc",
            content: [{ type: "script", attrs: { src: "https://foreign.test" } }],
          },
        },
      },
    ]) {
      const before = await protectedState(f);
      const response = await json(`/api/v1/admin/entries/${home.id}/draft`, "PUT", {
        expectedRevision: 1,
        title: "unsafe",
        fields: {},
        blocks: [{ ...data, key: "hostile", schemaVersion: 1, position: 1000 }],
      });
      expect(response.status).toBe(422);
      expect(await protectedState(f)).toEqual(before);
      expect(await (await call("/api/v1/public/pages/home")).json()).toEqual(published);
    }
    const issuedResponse = await json("/api/v1/admin/api-tokens", "POST", { name: "one-time" });
    expect(issuedResponse.status).toBe(201);
    const issued = await issuedResponse.json();
    const stored = await f.query("select token_hash from api_tokens");
    expect(stored[0].token_hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(stored)).not.toContain(issued.token);
    expect(JSON.stringify(await (await call("/api/v1/admin/api-tokens")).json())).not.toContain(
      issued.token,
    );
    const authorization = { authorization: `Bearer ${issued.token}` };
    expect(
      (await call("/api/v1/public/build-export", "GET", undefined, authorization)).status,
    ).toBe(200);
    expect((await call(`/api/v1/admin/api-tokens/${issued.id}`, "DELETE")).status).toBe(200);
    const before = await protectedState(f);
    expect(
      (await call("/api/v1/public/build-export", "GET", undefined, authorization)).status,
    ).toBe(401);
    expect(await protectedState(f)).toEqual(before);
  }, 30000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: credential sentinels never escape runtime or provider diagnostics`, async () => {
    const sentinel = "credential-sentinel-security-no-disclosure-long-value";
    const diagnostics = [];
    vi.spyOn(console, "error").mockImplementation((...values) => diagnostics.push(values));
    vi.spyOn(console, "warn").mockImplementation((...values) => diagnostics.push(values));
    const f = await open(kind, {
      secret: sentinel,
      storageFault: sentinel,
      logger: {
        log(record) {
          diagnostics.push(record);
        },
      },
    });
    const peer = kind === "node" ? "198.51.100.151" : "198.51.100.152";
    const setup = await f.runtime.security.createSetupToken();
    await f.runtime.security.bootstrap({
      email: "sentinel@lace.test",
      password,
      token: setup.token,
    });
    const login = await f.call(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email: "sentinel@lace.test", password }),
      }),
      peer,
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.getSetCookie()[0].split(";")[0];
    const secrets = [sentinel, password, setup.token, cookie.split("=")[1]];
    // Auth/session success bodies and one-time setup/token reveals are intentional and not diagnostic surfaces.
    const rejectedProvider = await f.call(
      new Request(origin + "/api/auth/sign-out", {
        method: "POST",
        headers: {
          origin: `https://${sentinel}.foreign.test`,
          cookie,
          "content-type": "application/json",
        },
        body: "{}",
      }),
      peer,
    );
    expect(rejectedProvider.status).toBe(403);
    assertSecretFree(await rejectedProvider.text(), secrets, `${kind} provider error`);
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "error.png");
    const before = await protectedState(f);
    const failure = await f.call(
      new Request(origin + "/api/v1/admin/media", {
        method: "POST",
        headers: { origin, cookie },
        body: form,
      }),
      peer,
    );
    expect(failure.status).toBe(500);
    assertSecretFree(await failure.text(), secrets, `${kind} storage HTTP error`);
    expect(await protectedState(f)).toEqual(before);
    assertSecretFree(JSON.stringify(diagnostics), secrets, `${kind} captured diagnostics`);
    expect(() =>
      assertSecretFree(
        JSON.stringify([...diagnostics, sentinel]),
        secrets,
        `${kind} deliberate leak`,
      ),
    ).toThrow(`${kind} deliberate leak`);
    try {
      assertSecretFree(sentinel, secrets, "deliberate leak");
    } catch (error) {
      expect(error.message).not.toContain(sentinel);
    }
  }, 30000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: rejected import credentials receive authentication challenges`, async () => {
    const f = await open(kind);
    const setup = await f.runtime.security.createSetupToken();
    const { user: admin } = await f.runtime.security.bootstrap({
      email: "import-admin@lace.test",
      password,
      token: setup.token,
    });
    const creator = await createUserByInvitation(f.runtime.security, {
      email: "import-editor@lace.test",
      invitedBy: admin.id,
      now: Date.now(),
      password,
      role: "editor",
    });
    const now = Date.now();
    const issue = (createdBy, expiresAt) =>
      f.runtime.security.createImportToken({
        capabilities: ["content:import"],
        createdBy,
        expiresAt,
        name: "test",
        now,
      });
    const valid = await issue(admin.id, now + 60000);
    const expired = await issue(admin.id, now - 1);
    const revoked = await issue(admin.id, now + 60000);
    const disabled = await issue(creator.id, now + 60000);
    await f.runtime.security.revokeImportToken({ tokenId: revoked.id, now });
    await f.runtime.security.disableUser({ userId: creator.id });
    const wrongKind = await f.runtime.security.createBuildToken({ name: "wrong kind", now });
    const request = (token, path = "/api/v1/admin/content-models", extra = {}) =>
      f.call(
        new Request(origin + path, { headers: { authorization: `Bearer ${token}`, ...extra } }),
        "198.51.100.77",
      );
    for (const [path, challenge] of [
      ["/api/v1/admin/session", 'Session realm="lace"'],
      ["/api/v1/public/build-export", 'Bearer realm="lace"'],
      ["/api/v1/admin/content-models", 'Session realm="lace", Bearer realm="lace"'],
    ]) {
      const response = await f.call(new Request(origin + path), "198.51.100.77");
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe(challenge);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect((await request(valid.token)).status).toBe(200);
    expect((await request(valid.token, "/api/v1/admin/users")).status).toBe(403);
    for (const token of [
      "unknown",
      expired.token,
      revoked.token,
      disabled.token,
      wrongKind.token,
    ]) {
      const response = await request(token, undefined, {
        cookie: "better-auth.session_token=invalid",
      });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe(
        'Session realm="lace", Bearer realm="lace"',
      );
      expect((await response.json()).error.code).toBe("AUTHENTICATION_REQUIRED");
    }
  }, 30000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: buffered sign-in keeps independent provider and Lace identities`, async () => {
    const diagnostics = [];
    const f = await open(kind, { logger: { log: (entry) => diagnostics.push(entry) } });
    const invoke = (client, streamed) => {
      const body = JSON.stringify({ email: "buffered@lace.test", password });
      const headers = {
        origin,
        "content-type": "application/json",
        "x-lace-client-address": "192.0.2.99",
        "x-forwarded-for": kind === "node" ? `192.0.2.99, ${client}` : "192.0.2.99",
        ...(streamed
          ? { "transfer-encoding": "chunked" }
          : { "content-length": String(Buffer.byteLength(body)) }),
      };
      return f.call(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          headers,
          body: streamed
            ? new ReadableStream({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode(body));
                  controller.close();
                },
              })
            : body,
          ...(streamed ? { duplex: "half" } : {}),
        }),
        kind === "node" ? "10.0.0.1" : client,
      );
    };
    const a = kind === "node" ? "198.51.100.201" : "198.51.100.211",
      b = kind === "node" ? "198.51.100.202" : "198.51.100.212";
    for (let index = 0; index < 3; index++) {
      expect((await invoke(a, index % 2 === 0)).status).not.toBe(429);
      expect((await invoke(b, true)).status).not.toBe(429);
    }
    const blocked = await invoke(a, true);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("x-retry-after")).not.toBeNull();
    const rows = await f.rows();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.request_count).sort()).toEqual([3, 4]);
    expect(JSON.stringify(rows)).not.toMatch(/198\.51\.100|buffered@lace\.test/u);
    expect(JSON.stringify(diagnostics)).not.toMatch(/198\.51\.100|buffered@lace\.test/u);
    expect((await invoke(b, false)).status).toBe(429);
  }, 30000);
}

for (const kind of ["node", "cloudflare"]) {
  test(`${kind}: missing identity and oversized streams retain conservative boundaries`, async () => {
    const f = await open(kind);
    const make = (path, size, headers = {}) =>
      new Request(origin + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "transfer-encoding": "chunked",
          "x-lace-client-address": "192.0.2.9",
          "x-forwarded-for": "192.0.2.8",
          ...headers,
        },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(size).fill(32));
            controller.close();
          },
        }),
        duplex: "half",
      });
    for (const path of ["/api/auth/sign-in/email", "/api/v1/setup/admin"]) {
      const result = await f.call(
        make(path, 1_048_577),
        kind === "node" ? "198.51.100.1" : "198.51.100.2",
      );
      expect(result.status).toBe(413);
    }
    expect(await f.rows()).toEqual([]);
    for (let index = 0; index < 2; index++) {
      const request = make("/api/v1/setup/admin", 2, { "x-forwarded-for": `192.0.2.${index + 1}` });
      const result =
        index === 0 ? await f.runtime.app.fetch(request) : await f.call(request, undefined);
      expect(result.status).not.toBe(413);
    }
    expect((await f.rows()).map((row) => row.request_count)).toEqual([2]);
  }, 30000);
}

test("node: malformed proxy chains use the transport peer for both limiters", async () => {
  const f = await open("node");
  const send = (index) =>
    f.call(
      new Request(`${origin}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "transfer-encoding": "chunked",
          "x-forwarded-for": `invalid-${index}, 198.51.100.9`,
          "x-lace-client-address": `192.0.2.${index}`,
        },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(JSON.stringify({ email: "missing@lace.test", password })),
            );
            controller.close();
          },
        }),
        duplex: "half",
      }),
      "10.0.0.3",
    );
  for (let index = 1; index <= 3; index++) expect((await send(index)).status).not.toBe(429);
  const blocked = await send(4);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("x-retry-after")).not.toBeNull();
  expect((await f.rows()).map((row) => row.request_count)).toEqual([4]);
}, 30000);

test("cloudflare: missing ingress and direct app calls share the provider fallback", async () => {
  const f = await open("cloudflare");
  const send = (index) => {
    const request = new Request(`${origin}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "transfer-encoding": "chunked",
        "x-forwarded-for": `192.0.2.${index}`,
        "x-lace-client-address": `192.0.2.${index}`,
      },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(JSON.stringify({ email: "missing@lace.test", password })),
          );
          controller.close();
        },
      }),
      duplex: "half",
    });
    return index % 2 ? f.runtime.app.fetch(request) : f.call(request, undefined);
  };
  for (let index = 1; index <= 3; index++) expect((await send(index)).status).not.toBe(429);
  const blocked = await send(4);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("x-retry-after")).not.toBeNull();
  expect((await f.rows()).map((row) => row.request_count)).toEqual([4]);
}, 30000);
