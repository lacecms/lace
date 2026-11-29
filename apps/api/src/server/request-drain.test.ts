import { expect, test } from "vitest";
import { RequestDrain } from "./request-drain.js";

test("drain includes deferred work registered by an accepted request while shutting down", async () => {
  const drain = new RequestDrain();
  const request = Promise.withResolvers<void>();
  const deferred = Promise.withResolvers<void>();
  void drain.track(
    request.promise.then(() => {
      void drain.track(deferred.promise);
    }),
  );
  let closed = false;
  const stopping = drain.settle().then(() => {
    closed = true;
  });
  request.resolve();
  await request.promise;
  expect(closed).toBe(false);
  deferred.resolve();
  await stopping;
  expect(closed).toBe(true);
});
