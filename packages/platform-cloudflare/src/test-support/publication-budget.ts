import { expect, vi } from "vitest";
import { MAX_PUBLICATION_SELECTION } from "@lacecms/content";
import { measureInvocation } from "./invocation-budget.js";
import { countingD1 } from "./d1-test-harness.js";
import { object, string } from "./json.js";
import { type createWorkerFixture, origin } from "./worker-harness.js";

/** The first reviewed draft carries all 200 mixed blocks/references. The other 99 are current. */
export async function measurePublicationGroup(
  f: Awaited<ReturnType<typeof createWorkerFixture>>,
  entryId: string,
) {
  const db = f.local.database;
  const ids = Array.from({ length: MAX_PUBLICATION_SELECTION - 1 }, (_, index) =>
    String(index).padStart(255, "文"),
  );
  const encoded = JSON.stringify(ids);
  await db.batch([
    db
      .prepare(
        "insert into content_entries (id,model_key,created_by,created_at,updated_at) select value,'notes','admin',1,1 from json_each(?)",
      )
      .bind(encoded),
    db
      .prepare(`insert into content_snapshots (id,entry_id,revision,slug,title,fields_json,schema_version,created_at,updated_at,updated_by)
      select value||suffix,value,1,'note-'||key,value,'{}',1,1,1,'admin' from json_each(?) cross join (select '-draft' as suffix union all select '-public')`)
      .bind(encoded),
    db
      .prepare(
        "update content_entries set draft_snapshot_id=id||'-draft',published_snapshot_id=id||'-public' where id in (select value from json_each(?))",
      )
      .bind(encoded),
  ]);
  const counted = countingD1(db);
  const send = vi.fn(async () => {});
  const env = { ...f.env, DB: counted.binding, PUBLICATION_QUEUE: { send } };
  const selection = [entryId, ...ids].map((id) => ({ entryId: id, revision: 1 }));
  const path = "/api/v1/admin/collections/notes/publication-groups";
  async function submit(rows: typeof selection) {
    return f.worker.fetch(
      new Request(origin + path, {
        method: "POST",
        headers: {
          cookie: string(f.cookie),
          "content-type": "application/json",
          "idempotency-key": "budget",
          "cf-connecting-ip": "203.0.113.190",
        },
        body: JSON.stringify({ selection: rows }),
      }),
      env,
      f.ctx,
    );
  }
  const measure = <T>(name: string, run: () => Promise<T>) =>
    measureInvocation(name, counted.stats, run);
  const oversized = await measure("oversize", () =>
    submit([...selection, { entryId: "extra", revision: 1 }]),
  );
  expect(oversized.status).toBe(422);
  expect(await db.prepare("select count(*) as n from publication_groups").first()).toEqual({
    n: 0,
  });
  expect(send).not.toHaveBeenCalled();
  const accepted = await measure("admission", () => submit(selection));
  expect(accepted.status).toBe(202);
  const groupId = string(object(await accepted.json()).groupId);
  const msg = { body: { version: 1, groupId }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
  const consume = () => f.worker.queue({ messages: [msg] }, env, f.ctx);
  await db
    .prepare(`create trigger inject_transient before update of state on publication_group_items
    when new.state='published' begin select raise(abort, 'D1_ERROR: overloaded'); end`)
    .run();
  await measure("transient retry after full batch rollback", consume);
  await db.prepare("drop trigger inject_transient").run();
  f.advance(1100);
  await measure("publish maximum draft", consume);
  await measure("already current", consume);
  for (let index = 1; index < ids.length; index++) await consume();
  await measure("closure and post-commit dispatch", consume);
  expect(msg.retry).not.toHaveBeenCalled();
  expect((await f.call(path + "/" + groupId)).body).toMatchObject({
    counts: { published: 1, current: ids.length, pending: 0, failed: 0 },
    receipt: { eventId: expect.any(String) },
  });
}
