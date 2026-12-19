import { afterEach, expect, test, vi } from "vitest";
import { MEDIA_THUMBNAIL_PREFIX } from "@lacecms/application";
import { createCloudflareWorker } from "./index.js";
import { measureInvocation } from "./test-support/invocation-budget.js";
import { countingD1 } from "./test-support/d1-test-harness.js";
import { enabledSchedules, seedSchedules } from "./test-support/schedule-queue.js";
import { createWorkerFixture } from "./test-support/worker-harness.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllGlobals();
});

test.each([
  { hasInvalidMedia: false, queue: false, phase: 0 },
  { hasInvalidMedia: true, queue: false, phase: 1 },
  ...[0, 1, 2].flatMap((phase) =>
    [true, false].map((hasInvalidMedia) => ({ hasInvalidMedia, queue: true, phase })),
  ),
])(
  "a mixed scheduled run stays within D1 budgets (invalid media: $hasInvalidMedia, queue: $queue, phase: $phase)",
  async ({ hasInvalidMedia, queue, phase }) => {
    const send = vi.fn(async (_body: object) => {});
    vi.stubGlobal("fetch", async (target: RequestInfo | URL) => {
      const url = String(target);
      if (url.includes("deploy_hooks"))
        return Response.json({ success: true, result: { id: "new-provider" } });
      const id = url.split("/").at(-1);
      return Response.json({
        success: true,
        result: { id, is_skipped: false, latest_stage: { name: "deploy", status: "success" } },
      });
    });
    const fixture = await createWorkerFixture(createCloudflareWorker, cleanups, {
      buildTrigger: undefined,
      env: {
        ...enabledSchedules,
        ...(queue && { PUBLICATION_QUEUE: { send } }),
        LACE_DEPLOY_HOOK_URL:
          "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/hook",
        LACE_PAGES_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
        LACE_PAGES_API_TOKEN: "pages-token",
        LACE_PAGES_PROJECT_NAME: "my-site",
      },
    });
    const db = fixture.local.database;
    await db.prepare("delete from outbox_events").run();
    const fixedMinute = Math.floor(fixture.now() / 180_000) * 180_000 + phase * 60_000 + 10_000;
    fixture.advance(fixedMinute - fixture.now());
    const now = fixture.now();
    if (queue) {
      await seedSchedules(db, 5);
      await db.batch([
        db.prepare(`with recursive seq(i) as (values(1) union all select i+1 from seq where i<21)
          insert into publication_groups(id,actor_id,model_key,request_key,fingerprint,created_at,due_at,closed_at)
          select 'expired-'||i,'admin','notes','expired-'||i,'digest',1,1,2 from seq`),
        db.prepare(`with recursive seq(i) as (values(1) union all select i+1 from seq where i<100)
          insert into publication_group_items(group_id,entry_id,ordinal,label,revision,state)
          select g.id,'entry-'||i,i,'reviewed',1,'current' from publication_groups g cross join seq`),
      ]);
      for (let i = 0; i < 5; i++)
        await db
          .prepare(
            "insert into publication_groups(id,actor_id,model_key,request_key,fingerprint,created_at,due_at) values (?,'admin','notes',?,'digest',1,1)",
          )
          .bind("recover-" + i, "key-" + i)
          .run();
    }
    for (let i = 0; i < 5; i += 1) {
      const id = `tracked-${i}`;
      await db
        .prepare(
          "insert into outbox_events (id,type,payload_json,attempts,available_at,processed_at,created_at) values (?, 'site.build.requested', '{}', 0, ?, ?, ?)",
        )
        .bind(id, now - 20_000, now - 19_000, now - 20_000)
        .run();
      await db
        .prepare(
          "insert into site_builds (id,reason,status,target_version,provider_build_id,requested_by,requested_at,started_at,provider_check_after) values (?, 'manual','running',0,?,'admin',?,?,?)",
        )
        .bind(id, `provider-${i}`, now - 20_000, now - 19_000, now - 1)
        .run();
      const media = `budget-media-${i}`;
      await db
        .prepare(
          "insert into media (id,storage_key,filename,mime_type,size,width,height,metadata_json,status,created_by,created_at,updated_at) values (?,?,'x.png','image/png',1,1,1,'{}','deleting','admin',1,1)",
        )
        .bind(media, `media/${media}`)
        .run();
      await db
        .prepare(
          "insert into outbox_events (id,type,payload_json,attempts,available_at,created_at) values (?, 'media.delete.requested', ?, 0, ?, ?)",
        )
        .bind(
          `delete-${i}`,
          JSON.stringify(
            i === 0 && hasInvalidMedia ? { mediaId: media, requestedBy: 3 } : { mediaId: media },
          ),
          now - 1,
          now - 1,
        )
        .run();
    }
    await db
      .prepare(
        "insert into outbox_events (id,type,payload_json,attempts,available_at,created_at) values ('pending-build','site.build.requested',?,0,?,?)",
      )
      .bind(
        JSON.stringify({
          publishedSnapshotId: null,
          reason: "manual",
          requestedAt: now - 10_000,
          requestedBy: "admin",
          targetVersion: 0,
        }),
        now - 1,
        now - 10_000,
      )
      .run();
    if (hasInvalidMedia)
      await fixture.local.bucket.put("media/budget-media-0", new Uint8Array([1]));
    await db
      .prepare(
        "insert into outbox_events (id,type,payload_json,attempts,available_at,created_at) values ('custom','custom.event','{}',0,1,1)",
      )
      .run();
    const counted = countingD1(db);
    const orphan = `${MEDIA_THUMBNAIL_PREFIX}orphan.webp`;
    await fixture.local.bucket.put(orphan, Uint8Array.of(42));
    let recoverySql: string | undefined;
    const observed = {
      ...counted.binding,
      prepare(sql: string) {
        if (sql.includes("update publication_groups set due_at=")) recoverySql = sql;
        return counted.binding.prepare(sql);
      },
    };
    await measureInvocation("mixed cron phase " + phase, counted.stats, () =>
      fixture.worker.scheduled({}, { ...fixture.env, DB: observed }, fixture.ctx),
    );
    expect(send).toHaveBeenCalledTimes(queue ? 8 : 0);
    if (queue) {
      expect(send.mock.calls.filter((args) => "scheduleId" in args[0])).toHaveLength(4);
    }
    if (queue)
      expect(
        await db
          .prepare("select count(*) as n from publication_groups where closed_at is not null")
          .first(),
      ).toEqual({ n: 1 });
    expect(counted.stats.queries).toBeLessThanOrEqual(50);
    expect(counted.stats.maxParameters).toBeLessThanOrEqual(100);
    expect(counted.stats.maxBatchStatements).toBeLessThanOrEqual(40);
    if (queue) {
      expect(recoverySql).toBeDefined();
      const plan = await db
        .prepare("explain query plan " + recoverySql)
        .bind(now, now - 60_000, 4, "guard")
        .all<{ detail: string }>();
      expect(plan.results.map((row) => row.detail).join(" ")).toContain(
        "publication_groups_due_idx",
      );
    }
    expect(await fixture.local.bucket.head(orphan)).toBeNull();
    expect(
      await db.prepare("select count(*) as n from media where id like 'budget-media-%'").first(),
    ).toEqual({ n: Number(hasInvalidMedia) + Number(queue) });
    if (hasInvalidMedia) {
      expect(
        await db.prepare("select status from media where id = 'budget-media-0'").first(),
      ).toEqual({
        status: "deleting",
      });
      expect(await fixture.local.bucket.head("media/budget-media-0")).not.toBeNull();
      expect(
        await db
          .prepare(
            "select attempts, last_error, processed_at is not null as done from outbox_events where id = 'delete-0'",
          )
          .first(),
      ).toEqual({
        attempts: 1,
        last_error: "invalid_media_deletion_event",
        done: 1,
      });
    }
    expect(
      await db
        .prepare("select locked_at, processed_at from outbox_events where id = 'custom'")
        .first(),
    ).toEqual({
      locked_at: null,
      processed_at: null,
    });
    expect(
      await db
        .prepare(
          "select count(*) as n from site_builds where id like 'tracked-%' and status = 'succeeded'",
        )
        .first(),
    ).toEqual({ n: 5 });
    expect(
      await db.prepare("select status from site_builds where id = 'pending-build'").first(),
    ).toEqual({ status: "running" });
    expect(
      await db
        .prepare("select provider_build_id from site_builds where id = 'pending-build'")
        .first(),
    ).toEqual({ provider_build_id: "new-provider" });
    expect(
      await db
        .prepare(
          "select processed_at is not null as done from outbox_events where id = 'pending-build'",
        )
        .first(),
    ).toEqual({ done: 1 });
  },
);
