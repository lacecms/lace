import {
  assertScheduleOpenApi,
  DeterministicClock,
  assertScheduleRest,
  assertScheduleRecovery,
  scheduleRestConfig,
} from "@lacecms/test-utils";
import { expect, test, onTestFinished, vi } from "vitest";
import { createCloudflareWorker } from "./index.js";
import { enabledSchedules, message } from "./test-support/schedule-queue.js";
import { object, string } from "./test-support/json.js";
import { unixMilliseconds } from "@lacecms/domain";
import { measureInvocation } from "./test-support/invocation-budget.js";
import { countingD1 } from "./test-support/d1-test-harness.js";
import { contractSql } from "./test-support/contract-sql.js";
import { createWorkerFixture, origin } from "./test-support/worker-harness.js";

test("Worker schedule operations are documented during intake pause", async () => {
  const cleanups: Array<() => unknown> = [];
  onTestFinished(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  const h = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: await scheduleRestConfig(),
  });
  await assertScheduleOpenApi(
    await h.runtime.app.fetch(new Request(origin + "/api/v1/openapi.json")),
    expect,
  );
  await h.signIn();
  expect((await h.call("/api/v1/admin/publication-schedules")).body).toMatchObject({
    intakeEnabled: false,
    items: [],
  });
});

test.each([false, true])(
  "session management and paused restore (recovery=%s)",
  async (recovery) => {
    const clock = new DeterministicClock(unixMilliseconds(Date.now()));
    const cleanups: Array<() => unknown> = [];
    onTestFinished(async () => {
      for (const cleanup of cleanups.reverse()) await cleanup();
    });
    const h = await createWorkerFixture(createCloudflareWorker, cleanups, {
      clock,
      env: { ...enabledSchedules, PUBLICATION_QUEUE: { send: vi.fn() } },
      config: await scheduleRestConfig(),
    });
    await h.signIn();
    let env = h.env;
    const verify = recovery ? assertScheduleRecovery : assertScheduleRest;
    await verify(
      {
        clock,
        repository: h.runtime.repository,
        sql: contractSql(h.local.database),
        abandon: (id: string) => h.runtime.repository.publicationSchedules.claim(id, clock.now()),
        pause: (processing = true) => {
          env = {
            ...h.env,
            LACE_SCHEDULE_PROCESSING_ENABLED: String(processing),
            LACE_SCHEDULE_INTAKE_ENABLED: "false",
          };
        },
        process: async (id) => {
          await h.worker.queue({ messages: [message(id)] }, env, h.ctx);
          return (await h.runtime.repository.publicationSchedules.summary(id))!.state;
        },
        request: async (path, init) => {
          const headers = new Headers({
            cookie: h.cookie!,
            origin,
            "cf-connecting-ip": "203.0.113.199",
          });
          new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
          const response = await h.worker.fetch(
            new Request(origin + path, { ...init, headers }),
            env,
            h.ctx,
          );
          await h.settle();
          return response;
        },
      },
      expect,
    );
  },
);

test("SP3 authenticated D1 invocation budgets include full tied pages", async () => {
  const cleanups: Array<() => unknown> = [];
  onTestFinished(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  const h = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: await scheduleRestConfig(),
  });
  await h.signIn();
  const sql = contractSql(h.local.database);
  await sql.run(`insert into content_entries(id,model_key,created_by,created_at,updated_at)
 with recursive n(i) as (values(1) union all select i+1 from n where i<201)
 select 'post-'||i,'posts',user.id,1,1 from n cross join user`);
  await sql.run(`insert into content_snapshots (id,entry_id,revision,slug,title,fields_json,schema_version,created_at,updated_at,updated_by)
 select 'draft-'||id,id,1,id,id,'{"body":"valid"}',1,1,1,created_by from content_entries`);
  await sql.run("update content_entries set draft_snapshot_id='draft-'||id");
  await sql.run(`insert into entry_publication_schedules(entry_id,schedule_id,version,scheduler_id,requested_at,created_at,updated_at,operation,actor_id,request_key,input_digest,state,process_at,notify_at)
 select id,'s-'||id,'v-'||id,created_by,10,1,1,'schedule',created_by,'seed','digest','pending',10,10 from content_entries where id!='post-1'`);
  const { binding, stats } = countingD1(h.local.database);
  const env = { ...h.env, ...enabledSchedules, PUBLICATION_QUEUE: { send: vi.fn() }, DB: binding };
  const call = async (name: string, path: string, method = "GET", body?: unknown, key = "put") =>
    measureInvocation("SP3 " + name, stats, async () => {
      const response = await h.worker.fetch(
        new Request(origin + "/api/v1/admin/" + path, {
          method,
          headers: {
            cookie: h.cookie!,
            origin,
            "cf-connecting-ip": "203.0.113.199",
            "content-type": "application/json",
            "idempotency-key": key,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        env,
        h.ctx,
      );
      await h.settle();
      const result = (await response.json()) as {
        version: string;
        items: unknown[];
        nextCursor?: string;
      };
      expect(response.status, JSON.stringify(result)).toBe(200);
      return result;
    });
  for (const view of ["pending", "results"]) {
    if (view === "results")
      await sql.run(
        "update entry_publication_schedules set state='current',completed_at=11,updated_at=11,revision=1,process_at=null,notify_at=null",
      );
    const path = "publication-schedules?limit=100&view=" + view;
    const first = await call(view, path);
    expect(first.items).toHaveLength(100);
    const last = await call(view + " continuation", path + "&after=" + first.nextCursor);
    expect(last.items).toHaveLength(100);
    expect(last.nextCursor).toBeUndefined();
  }
  const path = "entries/post-1/publication-schedule";
  await call("entry", path);
  const put = {
    expectedRevision: 1,
    expectedVersion: null,
    requestedAt: new Date(h.now() + 60000).toISOString(),
    acknowledgeLatest: true,
  };
  const accepted = await call("admission", path, "PUT", put);
  await call("PUT replay", path, "PUT", put);
  const replacement = await call(
    "replacement",
    path,
    "PUT",
    { ...put, expectedVersion: accepted.version },
    "replace",
  );
  const cancel = { expectedVersion: replacement.version };
  await call("cancel", path, "DELETE", cancel, "cancel");
  await call("DELETE replay", path, "DELETE", cancel, "cancel");
});

test("missing and malformed Queue bindings pause retained work without disabling session operations", async () => {
  const cleanups: Array<() => unknown> = [];
  onTestFinished(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  const h = await createWorkerFixture(createCloudflareWorker, cleanups, {
    config: await scheduleRestConfig(),
    env: {
      ...enabledSchedules,
      PUBLICATION_QUEUE: { send: vi.fn() },
      LACE_PUBLICATION_ADMISSION: "paused",
    },
  });
  await h.signIn();
  const draft = await h.call("/api/v1/admin/models/posts/entries", {
    method: "POST",
    json: { title: "example", slug: "example", fields: { body: "valid" }, blocks: [] },
  });
  const id = string(object(draft.body).id);
  const path = "/api/v1/admin/entries/" + id;
  const resource = path + "/publication-schedule";
  const put = {
    expectedVersion: null,
    expectedRevision: 1,
    acknowledgeLatest: true,
    requestedAt: new Date(h.now() + 10000).toISOString(),
  };
  const accepted = await h.call(resource, {
    method: "PUT",
    json: put,
    headers: { "idempotency-key": "original" },
  });
  expect(accepted.response.status).toBe(200);
  const version = string(object(accepted.body).version);
  const original = await h.runtime.repository.publicationSchedules.load(id);
  h.advance(20000);
  for (const producer of [undefined, { send: 0 }]) {
    const env = { ...h.env, PUBLICATION_QUEUE: producer };
    const request = async (method: string, body?: unknown, key = "fresh", url = resource) => {
      const response = await h.worker.fetch(
        new Request(origin + url, {
          method,
          headers: {
            cookie: h.cookie!,
            origin,
            "content-type": "application/json",
            "idempotency-key": key,
            "cf-connecting-ip": "203.0.113.192",
          },
          body: JSON.stringify(body),
        }),
        env,
        h.ctx,
      );
      await h.settle();
      return response;
    };
    expect(await (await request("GET")).json()).toMatchObject({ intakeEnabled: false, version });
    expect(
      (
        await request("PUT", {
          ...put,
          expectedVersion: version,
          requestedAt: new Date(h.now() + 60000).toISOString(),
        })
      ).status,
    ).toBe(503);
    expect((await request("PUT", put, "original")).status).toBe(200);
    const msg = message(original!.scheduleId);
    await h.worker.scheduled({}, env, h.ctx);
    await h.worker.queue({ messages: [msg] }, env, h.ctx);
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(await h.runtime.repository.publicationSchedules.load(id)).toEqual(original);
    if (producer) {
      expect((await request("DELETE", { expectedVersion: version }, "cancel")).status).toBe(200);
      expect(
        (await request("POST", { expectedRevision: 1 }, "publish", path + "/publish")).status,
      ).toBe(200);
    }
  }
});
