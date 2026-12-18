import {
  assertScheduleOpenApi,
  DeterministicClock,
  assertScheduleRest,
  scheduleRestConfig,
  InMemoryObjectStorage,
} from "@lacecms/test-utils";
import * as server from "@lacecms/server";
import { unixMilliseconds } from "@lacecms/domain";
import { processPublicationSchedule } from "@lacecms/application";
import { contractSql } from "../test-support/contract-sql.js";
import { expect, test, onTestFinished, vi } from "vitest";
import * as platform from "../index.js";
import { openNodeTestRuntime } from "../test-support/node-runtime-harness.js";

test("Node schedule operations are documented during intake pause", async () => {
  const h = await openNodeTestRuntime(platform, {
    config: await scheduleRestConfig(),
    storage: new InMemoryObjectStorage(),
    sync: true,
  });
  await assertScheduleOpenApi(await h.request("/api/v1/openapi.json"), expect);
  expect(await (await h.request("/api/v1/admin/publication-schedules")).json()).toMatchObject({
    intakeEnabled: false,
    items: [],
  });
});

test("SP3 session management and controlled execution on SQLite", async () => {
  const clock = new DeterministicClock(unixMilliseconds(Date.now()));
  let enabled = true;
  let content: server.LaceServices["content"];
  const compose = server.composeLaceServices;
  const spy = vi.spyOn(server, "composeLaceServices").mockImplementation((input) => {
    const services = compose({ ...input, scheduleIntakeEnabled: () => enabled });
    content = services.content;
    return services;
  });
  onTestFinished(() => spy.mockRestore());
  const h = await openNodeTestRuntime(platform, {
    actor: null,
    config: await scheduleRestConfig(),
    storage: new InMemoryObjectStorage(),
    sync: true,
    clock,
  });
  const { security, repository, database } = h.runtime;
  const credentials = { email: "publisher@lace.test", password: "schedule-test-password" };
  const setup = await security.createSetupToken();
  await security.bootstrap({ ...credentials, token: setup.token });
  const response = await h.request("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify(credentials),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie()[0]!.split(";")[0]!;
  await assertScheduleRest(
    {
      clock,
      repository,
      sql: contractSql(database.connection),
      pause: () => {
        enabled = false;
      },
      process: (id) =>
        processPublicationSchedule(repository.publicationSchedules, id, content, clock),
      request: (path, init) =>
        h.request(path, {
          ...init,
          headers: { cookie, ...Object.fromEntries(new Headers(init?.headers)) },
        }),
    },
    expect,
  );
});
