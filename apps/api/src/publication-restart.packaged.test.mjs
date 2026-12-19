import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { expect, onTestFinished, test } from "vitest";
import * as platform from "@lacecms/platform-node";
import {
  minioTestEnvironment,
  openNodeTestRuntime,
} from "../../../packages/platform-node/src/test-support/node-runtime-harness.ts";
import { loadProjectConfig } from "../dist/config/project-config.js";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function launch(entry, env) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../dist/" + entry + ".js", import.meta.url))],
    { env, stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (data) => {
    stderr += data;
  });
  const exited = once(child, "exit");
  const stop = async (expectedCode = 0) => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    const [code, signal] = await exited;
    if (signal || code !== expectedCode)
      throw Error("Maintenance process exited unexpectedly: " + stderr);
  };
  onTestFinished(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await exited;
    }
  });
  return stop;
}

test.each(["dev", "dispatcher"])(
  "%s drains and resumes confirmed publication and Trash groups across process restart",
  async (entry) => {
    const config = await loadProjectConfig();
    const h = await openNodeTestRuntime(platform, { config, sync: true });
    const { connection } = h.runtime.database;
    connection.exec(
      "insert into user (id,name,email,email_verified,role,disabled,created_at,updated_at) values ('test-admin','Admin','admin@lace.test',1,'admin',0,1,1)",
    );
    const selection = [];
    for (const slug of ["first", "second", "third"]) {
      const created = await h.request("/api/v1/admin/models/notes/entries", {
        method: "POST",
        body: JSON.stringify({ title: slug, slug, fields: {}, blocks: [] }),
      });
      expect(created.status).toBe(201);
      const row = await created.json();
      selection.push({ entryId: row.id, revision: row.draft.revision });
    }
    const path = "/api/v1/admin/collections/notes/publication-groups";
    const admitted = await h.request(path, {
      method: "POST",
      headers: { "idempotency-key": "restart" },
      body: JSON.stringify({ selection }),
    });
    expect(admitted.status).toBe(202);
    const { groupId } = await admitted.json();
    const admin = { id: "test-admin", role: "admin" };
    const trashDraft = await h.runtime.content.create({
      actor: admin,
      modelKey: "notes",
      title: "Trash group draft",
      fields: {},
      blocks: [],
    });
    const review = await h.runtime.trashGroups.review(admin, {
      action: "move",
      modelKey: "notes",
      selection: [{ entryId: trashDraft.id, expectedRevision: trashDraft.draft.revision }],
    });
    expect(review.status).toBe("reviewed");
    const trash = await h.runtime.trashGroups.confirm(admin, {
      confirmed: true,
      reviewId: review.review.reviewId,
      requestKey: "trash-restart",
    });
    expect(trash.status).toBe("accepted");

    // A media obligation is independently due during the first publication portion.
    const mediaId = "queued-media";
    const repo = h.runtime.repository;
    await repo.createMedia({
      id: mediaId,
      createdAt: 1,
      createdBy: "test-admin",
      filename: "queued.png",
      height: 1,
      width: 1,
      size: 1,
      mimeType: "image/png",
      storageKey: "media/" + mediaId,
    });
    await repo.markForDeletion({
      mediaId,
      requestedAt: 2,
      requestedBy: { id: "test-admin", role: "admin" },
      events: [
        {
          type: "media.delete.requested",
          requestedAt: 2,
          payload: { mediaId, requestedBy: "test-admin" },
        },
      ],
    });

    const syncBuild = connection
      .prepare("select id from outbox_events where type='site.build.requested'")
      .get();
    connection.prepare("update outbox_events set available_at=0 where id=?").run(syncBuild.id);
    const s3 = createServer((req, res) => {
      res.writeHead(200);
      res.end(
        req.url === "/build"
          ? JSON.stringify({ status: "succeeded", log: "Static build succeeded." })
          : undefined,
      );
    });
    const s3Port = await listen(s3);
    onTestFinished(() => new Promise((resolve) => s3.close(resolve)));
    const reservation = createServer();
    const apiPort = await listen(reservation);
    await new Promise((resolve) => reservation.close(resolve));
    const env = {
      ...minioTestEnvironment,
      LACE_HOST: "127.0.0.1",
      LACE_PORT: String(apiPort),
      ...(entry === "dispatcher" && {
        LACE_BUILDER_URL: "http://127.0.0.1:" + s3Port,
        LACE_BUILDER_SECRET: "b".repeat(32),
      }),
      LACE_BACKUP_DRAIN: "true",
      LACE_MINIO_ENDPOINT: "http://127.0.0.1:" + s3Port,
      LACE_DATABASE_PATH: h.settings.databasePath,
      LACE_PUBLIC_BASE_URL: "https://lace.test/",
      LACE_AUTH_SECRET: "node-test-runtime-secret-at-least-32-characters",
    };
    const version = () => repo.publishedContentVersion();
    const before = await version();
    const stop = launch(entry, env);
    await expect
      .poll(async () => [await version(), await repo.loadMedia(mediaId)], {
        timeout: 8000,
        interval: 25,
      })
      .toEqual([before + 1, null]);
    await stop();
    const snapshot = () =>
      connection
        .prepare("select published_snapshot_id from content_entries where id=?")
        .get(selection[0].entryId);
    const first = snapshot();
    expect(first.published_snapshot_id).toBeTruthy();
    expect(await version()).toBe(before + 1);
    const groups = repo.publicationGroups;
    const read = () => groups.page(groupId, "test-admin", "notes", -1, 10, Date.now());
    expect((await read()).receipt).toBeNull();
    if (entry === "dispatcher")
      expect((await repo.getSiteBuild(syncBuild.id))?.status).toBe("succeeded");

    const stopReplacement = launch(entry, env);
    await expect.poll(async () => (await read()).closedAt, { timeout: 10000 }).toBeTypeOf("number");
    await expect
      .poll(
        async () =>
          (await h.runtime.trashGroups.page(admin, trash.groupId, { limit: 1 }))?.closedAt,
        { timeout: 10000 },
      )
      .toBeTypeOf("number");
    expect((await repo.listTrash({ limit: 1 })).items).toMatchObject([{ entryId: trashDraft.id }]);
    await stopReplacement();
    const result = await read();
    expect(result.counts).toEqual({ published: 3, failed: 0, current: 0, pending: 0 });
    expect(result.receipt.targetVersion).toBe(before + 3);
    expect(await version()).toBe(before + 3);
    expect(snapshot()).toEqual(first);
    const events = connection
      .prepare(
        "select id from outbox_events where type='site.build.requested' order by created_at,id",
      )
      .all();
    expect(events).toEqual(
      entry === "dispatcher"
        ? [syncBuild, { id: result.receipt.eventId }]
        : [{ id: result.receipt.eventId }],
    );
  },
  25000,
);

test.each(["dev", "dispatcher"])(
  "%s resumes a lost schedule lease and preserves the receipt across restart",
  async (entry) => {
    const h = await openNodeTestRuntime(platform, {
      config: await loadProjectConfig(),
      sync: true,
      actor: null,
    });
    const { connection } = h.runtime.database;
    const { repository: repo, security } = h.runtime;
    const credentials = { email: "admin@lace.test", password: "schedule-test-password" };
    const setup = await security.createSetupToken();
    await security.bootstrap({ ...credentials, token: setup.token });
    const response = await h.request("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify(credentials),
    });
    const cookie = response.headers.getSetCookie()[0].split(";")[0];
    const actor = connection.prepare("select id,role from user where role='admin'").get();
    const create = async (slug) => {
      const draft = await h.runtime.content.create({
        actor,
        modelKey: "notes",
        title: slug,
        slug,
        fields: {},
        blocks: [],
      });
      const now = Date.now() - 120000;
      await repo.publicationSchedules.store({
        entryId: draft.id,
        scheduleId: slug,
        version: slug,
        expectedVersion: null,
        requestedAt: now,
        now,
        command: {
          operation: "schedule",
          actorId: actor.id,
          requestKey: slug,
          inputDigest: "digest",
        },
      });
      return draft.id;
    };
    const id = await create("delayed");
    await repo.publicationSchedules.claim("delayed", Date.now() - 70000);
    const s3 = createServer((_req, res) => {
      res.writeHead(200);
      res.end();
    });
    const port = await listen(s3);
    onTestFinished(() => new Promise((resolve) => s3.close(resolve)));
    const reservation = createServer();
    const apiPort = await listen(reservation);
    await new Promise((resolve) => reservation.close(resolve));
    const env = {
      ...minioTestEnvironment,
      LACE_HOST: "127.0.0.1",
      LACE_PORT: String(apiPort),
      LACE_MINIO_ENDPOINT: "http://127.0.0.1:" + port,
      LACE_BACKUP_DRAIN: "true",
      LACE_DATABASE_PATH: h.settings.databasePath,
      LACE_PUBLIC_BASE_URL: "https://lace.test/",
      LACE_AUTH_SECRET: h.settings.authSecret,
      LACE_SCHEDULE_PROCESSING_ENABLED: "true",
      LACE_SCHEDULE_INTAKE_ENABLED: "true",
    };
    const inspect = async (state) => {
      const stop = launch("production", env);
      try {
        await expect
          .poll(
            async () => {
              try {
                const result = await fetch(
                  "http://127.0.0.1:" +
                    apiPort +
                    "/api/v1/admin/entries/" +
                    id +
                    "/publication-schedule",
                  { headers: { cookie } },
                );
                return await result.json();
              } catch {
                return null;
              }
            },
            { timeout: 8000 },
          )
          .toMatchObject({ intakeEnabled: true, schedule: { state } });
      } finally {
        await stop();
      }
    };
    connection.exec("delete from outbox_events");
    const before = await repo.publishedContentVersion();
    if (entry === "dispatcher") await inspect("pending");
    const stop = launch(entry, env);
    const read = () => repo.publicationSchedules.load(id);
    await expect
      .poll(read, { timeout: 8000 })
      .toMatchObject({ attempts: 2, state: "published", targetVersion: before + 1 });
    if (entry === "dispatcher") await inspect("published");
    await stop();
    const receipt = await read();
    const second = await create("interrupted");
    // Force a failed write on the next boot. A managed dispatcher must report unsafe drain.
    connection.exec(
      "create trigger interrupt before update on entry_publication_schedules when new.schedule_id='interrupted' and new.state='published' begin select raise(abort,'interrupted'); end",
    );
    const restart = launch(entry, env);
    await expect
      .poll(() => repo.publicationSchedules.load(second), { timeout: 8000 })
      .toMatchObject({ attempts: 1, state: "pending" });
    await restart(entry === "dispatcher" ? 1 : 0);
    expect(await read()).toEqual(receipt);
    expect(await repo.publishedContentVersion()).toBe(before + 1);
    expect(
      connection.prepare("select id from outbox_events where type='site.build.requested'").all(),
    ).toHaveLength(1);
  },
  30000,
);
