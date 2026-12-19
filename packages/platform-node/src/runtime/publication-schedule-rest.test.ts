import {
  assertScheduleOpenApi,
  DeterministicClock,
  assertScheduleRest,
  assertScheduleRecovery,
  scheduleRestConfig,
  InMemoryObjectStorage,
} from "@lacecms/test-utils";
import { unixMilliseconds } from "@lacecms/domain";
import { contractSql } from "../test-support/contract-sql.js";
import { expect, test, onTestFinished } from "vitest";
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

test.each([false, true])(
  "session management and paused restore (recovery=%s)",
  async (recovery) => {
    const clock = new DeterministicClock(unixMilliseconds(Date.now()));
    const config = await scheduleRestConfig();
    const storage = new InMemoryObjectStorage();
    const h = await openNodeTestRuntime(platform, {
      actor: null,
      config,
      storage,
      sync: true,
      clock,
      settings: {
        LACE_SCHEDULE_PROCESSING_ENABLED: "true",
        LACE_SCHEDULE_INTAKE_ENABLED: "true",
      },
    });
    let api = h.runtime;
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
    const verify = recovery ? assertScheduleRecovery : assertScheduleRest;
    await verify(
      {
        clock,
        repository,
        sql: contractSql(database.connection),
        abandon: (id: string) => repository.publicationSchedules.claim(id, clock.now()),
        pause: (processing = true) => {
          const replacement = platform.createNodeRuntime({
            config,
            clock,
            storage,
            settings: {
              ...h.settings,
              scheduleProcessingEnabled: processing,
              scheduleIntakeEnabled: false,
            },
            logger: { log() {} },
          });
          api = replacement;
          onTestFinished(() => replacement.close());
        },
        process: () => api.pollPublicationSchedule(),
        request: async (path, init) =>
          api.app.fetch(
            new Request("https://lace.test" + path, {
              ...init,
              headers: {
                cookie,
                origin: "https://lace.test",
                "content-type": "application/json",
                ...Object.fromEntries(new Headers(init?.headers)),
              },
            }),
          ),
      },
      expect,
    );
  },
);
