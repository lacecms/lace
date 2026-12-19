import { expect } from "vitest";

export const enabled = { processing: true, intake: true };
export const paused = { processing: false, intake: false };
export function scheduleControl() {
  let time = Math.floor(Date.now() / 60000) * 60000;
  const messages = [];
  const clock = { now: () => time };
  const options = {
    clock,
    schedule: enabled,
    publicationQueue: {
      send: async (body) => {
        messages.push(body);
      },
    },
  };
  async function deliver(f, body) {
    let acknowledged = false;
    await f.deliverPublication({
      body,
      attempts: 1,
      ack() {
        acknowledged = true;
      },
      retry() {
        throw Error("Unexpected Queue retry");
      },
    });
    expect(acknowledged).toBe(true);
  }
  async function tick(f, expected = []) {
    if (f.kind === "node") {
      const outcomes = [];
      for (let i = 0; i < Math.max(1, expected.length); i++)
        outcomes.push(await f.runtime.pollPublicationSchedule());
      if (!expected.length) expect(outcomes).toEqual(["skipped"]);
      else expect(outcomes).not.toContain("skipped");
    } else {
      await f.runMinute();
      const batch = messages.splice(0);
      expect(batch).toHaveLength(expected.length);
      for (const body of batch) {
        expect(body).toEqual({
          version: 1,
          type: "publication-schedule",
          scheduleId: expect.any(String),
        });
        expect(expected).toContain(body.scheduleId);
        await deliver(f, body);
      }
      return batch;
    }
    return [];
  }
  return {
    options,
    tick,
    deliver,
    now: clock.now,
    advance(ms) {
      time += ms;
    },
  };
}
export async function json(f, path, options = {}) {
  const res = await f.call("/api/v1/admin/" + path, { cookie: f.cookies.admin, ...options });
  expect(res.ok, `${options.method ?? "GET"} ${path}: ${res.status}`).toBe(true);
  return res.json();
}
export const schedulePath = (id) => "entries/" + id + "/publication-schedule";
export function createPost(f, title, slug) {
  return json(f, "models/posts/entries", {
    method: "POST",
    json: { title, slug, fields: { publishedAt: "2026-11-28" }, blocks: [] },
  });
}
export function reserve(f, id, when) {
  return json(f, schedulePath(id), {
    method: "PUT",
    headers: { "idempotency-key": crypto.randomUUID() },
    json: {
      expectedRevision: 1,
      expectedVersion: null,
      requestedAt: new Date(when).toISOString(),
      acknowledgeLatest: true,
    },
  });
}

export function cancel(f, item) {
  return json(f, schedulePath(item.entryId), {
    method: "DELETE",
    headers: { "idempotency-key": crypto.randomUUID() },
    json: { expectedVersion: item.version },
  });
}
export async function inspect(f) {
  const pending = await json(f, "publication-schedules");
  const results = await json(f, "publication-schedules?view=results");
  return { intake: pending.intakeEnabled, pending: pending.items, results: results.items };
}
