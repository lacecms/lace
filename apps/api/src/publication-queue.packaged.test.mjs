import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { createCloudflareWorker } from "@lacecms/platform-cloudflare";
import { generateProject } from "../../../packages/create-lace/src/generator/project.ts";
import templateConfig from "../../../packages/create-lace/templates/lace.config.ts";
import {
  createWorkerFixture,
  secret,
  origin,
} from "../../../packages/platform-cloudflare/src/test-support/worker-harness.ts";
import { buildWorkerBundle } from "./test-support/worker-bundle-harness.ts";

test.each(["engine", "generated"])(
  "%s Worker delivers groups, Trash and scheduled publication through its local Queue",
  async (kind) => {
    const cleanups = [];
    onTestFinished(async () => {
      for (const cleanup of cleanups.reverse()) await cleanup();
    });
    let workerDirectory;
    if (kind === "generated") {
      const parent = await mkdtemp(join(tmpdir(), "lace-queue-"));
      cleanups.push(() => rm(parent, { recursive: true, force: true }));
      const project = await generateProject({
        target: join(parent, "local-site"),
        cloudflare: true,
      });
      const scope = join(project.path, "node_modules", "@lacecms");
      await mkdir(scope, { recursive: true });
      for (const name of ["config", "content", "platform-cloudflare"])
        await symlink(
          new URL(`../../../packages/${name}`, import.meta.url),
          join(scope, name),
          "dir",
        );
      workerDirectory = join(project.path, "worker");
    }
    const built = await buildWorkerBundle({ workerDirectory });
    cleanups.push(built.dispose);
    const { producers, consumers } = built.config.queues;
    expect(built.config.triggers.crons).toContain("*/3 * * * *");
    const [consumer] = consumers;
    expect(producers).toEqual([{ binding: "PUBLICATION_QUEUE", queue: consumer.queue }]);
    expect(consumer).toMatchObject({ max_batch_size: 1, max_concurrency: 1 });
    const flags = {
      LACE_SCHEDULE_PROCESSING_ENABLED: "true",
      LACE_SCHEDULE_INTAKE_ENABLED: "true",
    };
    const fixture = await createWorkerFixture(createCloudflareWorker, cleanups, {
      ...(kind === "generated" && { config: templateConfig }),
      localWorker: {
        script: built.bundle,
        bindings: { ...flags, LACE_AUTH_SECRET: secret, LACE_PUBLIC_BASE_URL: origin + "/" },
        publicationQueue: {
          name: consumer.queue,
          maxBatchSize: consumer.max_batch_size,
          maxBatchTimeout: consumer.max_batch_timeout,
        },
      },
    });
    await fixture.signIn();
    const call = async (path, body, headers = {}, method = body ? "POST" : "GET") => {
      const response = await fixture.local.dispatchFetch(origin + path, {
        method,
        headers: {
          cookie: fixture.cookie,
          origin,
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.50",
          ...headers,
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    };
    const configPath = "/api/v1/admin/publication-groups/config";
    const path = "/api/v1/admin/collections/posts/publication-groups";
    expect((await call(configPath)).body.available).toBe(true);
    const created = await call("/api/v1/admin/models/posts/entries", {
      title: "Queue journey",
      slug: "queue-journey",
      blocks: [],
      fields: kind === "engine" ? { publishedAt: "2026-11-28" } : {},
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const rows = { selection: [{ entryId: created.body.id, revision: 1 }] };
    const key = { "Idempotency-Key": "local-journey" };
    expect((await fixture.call(configPath)).body.available).toBe(false);
    expect(
      (await fixture.call(path, { json: rows, method: "POST", headers: key })).response.status,
    ).toBe(503);
    const submitted = await call(path, rows, key);
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(202);
    const statusPath = path + "/" + submitted.body.groupId;
    await expect
      .poll(async () => (await call(statusPath)).body, { timeout: 20000 })
      .toMatchObject({
        closedAt: expect.any(String),
        counts: { published: 1, failed: 0, current: 0, pending: 0 },
        receipt: { eventId: expect.any(String) },
      });
    expect((await fixture.call(statusPath)).body.counts.published).toBe(1);
    const standalone = await fixture.call("/api/v1/admin/models/posts/entries", {
      method: "POST",
      json: {
        slug: "standalone",
        title: "Standalone",
        blocks: [],
        fields: kind === "engine" ? { publishedAt: "2026-11-28" } : {},
      },
    });
    expect(standalone.response.status).toBe(201);
    expect(
      (
        await fixture.call("/api/v1/admin/entries/" + standalone.body.id + "/publish", {
          method: "POST",
          json: { expectedRevision: 1 },
        })
      ).response.status,
    ).toBe(200);
    await fixture.settle();
    const queue = await fixture.local.getQueueProducer("PUBLICATION_QUEUE");
    const scheduled = await call("/api/v1/admin/models/posts/entries", {
      title: "Scheduled",
      slug: "schedule-journey",
      blocks: [],
      fields: kind === "engine" ? { publishedAt: "2026-11-28" } : {},
    });
    expect(scheduled.status).toBe(201);
    const resource = "/api/v1/admin/entries/" + scheduled.body.id + "/publication-schedule";
    const pending = await call(
      resource,
      {
        expectedVersion: null,
        expectedRevision: 1,
        acknowledgeLatest: true,
        requestedAt: new Date(Date.now() + 3000).toISOString(),
      },
      { "idempotency-key": "scheduled-journey" },
      "PUT",
    );
    expect(pending.status, JSON.stringify(pending.body)).toBe(200);
    expect(pending.body.intakeEnabled).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 3100));
    await fixture.worker.scheduled(
      {},
      { ...fixture.env, ...flags, PUBLICATION_QUEUE: queue },
      fixture.ctx,
    );
    await expect
      .poll(async () => (await call(resource)).body.schedule, { timeout: 20000 })
      .toMatchObject({
        scheduleId: pending.body.schedule.scheduleId,
        state: "published",
        revision: 1,
      });
    const { trashGroups } = fixture.worker.runtime({ ...fixture.env, PUBLICATION_QUEUE: queue });
    const account = await fixture.local.database
      .prepare("select id from user where email=?")
      .bind("admin@lace.test")
      .first();
    const actor = { id: account.id, role: "admin" };
    const review = await trashGroups.review(actor, {
      action: "move",
      modelKey: "posts",
      selection: [{ entryId: standalone.body.id, expectedRevision: 1 }],
    });
    expect(review.status).toBe("reviewed");
    const trash = await trashGroups.confirm(actor, {
      reviewId: review.review.reviewId,
      requestKey: "trash-queue-journey",
      confirmed: true,
    });
    expect(trash.status).toBe("accepted");
    await expect
      .poll(async () => trashGroups.page(actor, trash.groupId, { limit: 1 }), { timeout: 20000 })
      .toMatchObject({
        closedAt: expect.any(Number),
        counts: { moved: 1, failed: 0, pending: 0 },
        build: { eventId: expect.any(String) },
      });
  },
  90000,
);
