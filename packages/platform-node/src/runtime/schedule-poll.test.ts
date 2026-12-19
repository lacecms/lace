import { expect, test, vi } from "vitest";
import { DeterministicClock, scheduleRestConfig, InMemoryObjectStorage } from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import * as platform from "../index.js";
import { openNodeTestRuntime } from "../test-support/node-runtime-harness.js";

async function setup(enabled = true) {
  const clock = new DeterministicClock(unixMilliseconds(100));
  const { runtime } = await openNodeTestRuntime(platform, {
    clock,
    config: await scheduleRestConfig(),
    storage: new InMemoryObjectStorage(),
    sync: true,
    settings: { LACE_SCHEDULE_PROCESSING_ENABLED: String(enabled) },
  });
  const db = runtime.database.connection;
  db.exec(
    "insert into user(id,name,email,email_verified,role,disabled,created_at,updated_at) values ('test-admin','Admin','admin@lace.test',1,'admin',0,1,1)",
  );
  const schedules = runtime.repository.publicationSchedules;
  const ids: string[] = [];
  for (const slug of ["a", "b"]) {
    const response = await runtime.app.fetch(
      new Request("https://lace.test/api/v1/admin/models/posts/entries", {
        method: "POST",
        headers: { origin: "https://lace.test", "content-type": "application/json" },
        body: JSON.stringify({ slug, title: slug, fields: { body: "valid" }, blocks: [] }),
      }),
    );
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    ids.push(id);
    await schedules.store({
      entryId: id,
      scheduleId: slug,
      version: slug,
      expectedVersion: null,
      requestedAt: 110,
      now: 100,
      command: {
        operation: "schedule",
        actorId: "test-admin",
        requestKey: slug,
        inputDigest: "digest",
      },
    });
  }
  return { clock, schedules, poll: runtime.pollPublicationSchedule, db, ids };
}

test("single poll checks due work and stops after a lost race", async () => {
  const { clock, schedules, poll, ids } = await setup();
  const claim = vi.spyOn(schedules, "claim");
  expect(await poll()).toBe("skipped");
  expect(claim).not.toHaveBeenCalled();
  clock.advanceBy(10);
  const race = Promise.all([poll(), poll()]);
  expect((await race).sort()).toEqual(["published", "skipped"]);
  expect(claim.mock.calls).toEqual([
    ["a", 110],
    ["a", 110],
  ]);
  expect(await schedules.load(ids[1]!)).toMatchObject({ attempts: 0 });
  expect(await poll()).toBe("published");
});
test("poll respects durable retry and settles the expired fifth attempt", async () => {
  const { clock, schedules, poll, db } = await setup();
  clock.advanceBy(10);
  await schedules.retry((await schedules.claim("a", 110))!, 110);
  db.exec(
    "update entry_publication_schedules set lease_until=111,attempts=5,lease_generation=5 where schedule_id='b'",
  );
  expect(await poll()).toBe("skipped");
  clock.advanceBy(1);
  expect(await poll()).toBe("failed");
  expect(await schedules.summary("b")).toMatchObject({ reason: "attempts_exhausted", attempts: 5 });
  expect(await poll()).toBe("skipped");
  clock.advanceBy(59999);
  expect(await poll()).toBe("published");
  expect(await schedules.summary("a")).toMatchObject({ attempts: 2 });
});
test("processing pause prevents selection", async () => {
  const { clock, schedules, poll } = await setup(false);
  const scan = vi.spyOn(schedules, "candidates");
  clock.advanceBy(10);
  expect(await poll()).toBe("skipped");
  expect(scan).not.toHaveBeenCalled();
});
test("stop during selection prevents a new claim", async () => {
  const { clock, schedules, poll } = await setup();
  clock.advanceBy(10);
  const controller = new AbortController();
  const pending = poll(controller.signal);
  controller.abort();
  expect(await pending).toBe("skipped");
  expect(await schedules.summary("a")).toMatchObject({ attempts: 0 });
});
