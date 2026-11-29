# SDK response body cancellation verification

Verified locally on 2026-11-29 with Node `v24.22.1` and pnpm `12.21.0`.
The working tree used base revision `14067529512f7b17f75ae61042a92c39f2401d3e`
and SDK client source blob `54aec6474366dbea2b69b559798972a254260fef`. The
probe imported `packages/sdk/dist/index.js` after the SDK build ran from source.

## Observed results

| Scenario | Result |
| --- | --- |
| Immediate headers and stalled page JSON | A 40 ms budget expired after 43 ms with `LaceTimeoutError`. The request aborted and cancelled the stream. |
| Immediate headers and stalled build export | The same budget expired after 42 ms with `LaceTimeoutError`. The request aborted and cancelled the stream. |
| Caller abort during page and export body reads | All four combinations, with and without `timeoutMs`, settled in under 1 ms from invocation in this run. Each returned `LaceTransportError` with the exact caller reason, even when the caller supplied a `LaceTimeoutError` object. |
| Stalled export continuation | The first page finished, an 80 ms first-page callback completed, and the continuation received a fresh budget. Its timeout rejected the operation after exactly two requests. |
| Stalled HTTP 403 envelope | The export rejected with `LaceTimeoutError` and cancelled the stream. |
| Malformed JSON | The page rejected with `LaceContractError` and released the reader. |
| Valid JSON and conditional HTTP 304 | A split UTF-8 character decoded correctly, the reader was unlocked, and timers and listeners were cleared. The 304 returned unchanged without reading a body. Later caller abort and the elapsed deadline left the completed request signals unaborted. |
| Native Node fetch over loopback | A page deadline and an export caller abort both interrupted a locked body read. The server observed both responses close before EOF, and both client reader locks were released. |

The timing observations are descriptive. The probe asserts the error class,
cause identity, stream cancellation, and resource release. It uses in-memory
Web streams and a supplemental native Node fetch check with a local HTTP
server. Browser and Worker fetch were outside this verification run.

The native check used `node:http` on an ephemeral port at `127.0.0.1`.
For each request the server flushed a 200 with ETag `"7"`, wrote a single
`{` byte, and left the body open. It recorded `response.writableEnded` at
`close`. The probe waited until the native fetch response body was locked,
then let a 250 ms page deadline fire or aborted the export caller signal.
Both requests rejected with the expected typed error and the server recorded
`writableEnded === false` for both. Opening the loopback port required
running outside the default sandbox.

## Reproduction

From the repository root, run the following one-off probe. It does not run
under the test suite or CI.

```sh
pnpm exec turbo run build --filter=@lacecms/sdk
node --input-type=module <<'NODE'
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import {
  createLaceClient, LaceContractError, LaceTimeoutError, LaceTransportError,
} from "./packages/sdk/dist/index.js";

const page = {
  entry: {
    blocks: [], fields: {}, id: "home", modelKey: "home", path: "/",
    publishedAt: "2026-09-20T00:00:00.000Z", title: "Café", internalLinks: [],
  },
  media: {},
};
const exportPage = {
  formatVersion: 2, version: 7, entries: [], globals: [], media: {},
  seo: { defaults: null, models: {} },
};
const etag = '"7"';
const timeoutMs = 40;

function fixture(value, { stall = false, status = 200 } = {}) {
  const reading = Promise.withResolvers();
  const cancelled = [];
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const split = Math.max(1, bytes.indexOf(0xc3) + 1);
  const chunks = [bytes.slice(0, split), bytes.slice(split)];
  const body = new ReadableStream({
    pull(controller) {
      reading.resolve();
      if (stall) return;
      controller.enqueue(chunks.shift());
      if (!chunks.length) controller.close();
    },
    cancel(reason) { cancelled.push(reason); },
  }, { highWaterMark: 0 });
  return { body, reading: reading.promise, cancelled, response: new Response(body, { status, headers: { etag } }) };
}

function client(fetch, ms = timeoutMs) {
  return createLaceClient({ baseUrl: "https://cms.example", fetch, ...(ms === null ? {} : { timeoutMs: ms }) });
}

function assertReleased(stream, signal, caller) {
  assert.equal(stream.body.locked, false);
  assert.equal(getEventListeners(signal, "abort").length, 0);
  if (caller) assert.equal(getEventListeners(caller.signal, "abort").length, 0);
}

const watchdog = new AbortController();
const checks = async () => {
  for (const [label, data, invoke] of [
    ["page", page, (sdk, options) => sdk.getPage("home", options)],
    ["export", exportPage, (sdk, options) => sdk.getBuildExport(options)],
  ]) {
    for (const mode of ["timeout", "caller with timeout", "caller without timeout"]) {
      const stream = fixture(data, { stall: true });
      const caller = new AbortController();
      // An Error of the timeout class supplied by the caller must still be a caller abort.
      const reason = new LaceTimeoutError(123);
      let signal;
      const sdk = client(async (_url, init) => {
        signal = init.signal;
        return stream.response;
      }, mode === "timeout" ? timeoutMs : mode === "caller with timeout" ? 500 : null);
      const start = performance.now();
      const pending = invoke(sdk, { signal: caller.signal });
      const rejected = assert.rejects(pending, (error) => mode === "timeout"
        ? error instanceof LaceTimeoutError && error === signal.reason
        : error.constructor === LaceTransportError && error.cause === reason);
      await stream.reading;
      if (mode !== "timeout") caller.abort(reason);
      await rejected;
      assert.deepEqual(stream.cancelled, [signal.reason]);
      assertReleased(stream, signal, caller);
      console.log(label, mode, Math.round(performance.now() - start) + " ms");
    }
  }

  const entry = page.entry;
  const first = fixture({ ...exportPage, entries: [entry], nextCursor: "next" });
  const next = fixture({
    formatVersion: 2, version: 7, entries: [{ ...entry, id: "next", path: "/next" }], media: {},
  }, { stall: true });
  const requests = [];
  const sdk = client(async (url, { signal }) => {
    requests.push({ after: url.searchParams.get("after"), signal });
    return requests.length === 1 ? first.response : next.response;
  });
  await assert.rejects(
    sdk.getBuildExport({ onFirstPage: () => delay(timeoutMs * 2) }),
    LaceTimeoutError,
  );
  assert.deepEqual(requests.map(({ after }) => after), [null, "next"]);
  assert.equal(requests[0].signal.aborted, false);
  assert.notEqual(requests[0].signal, requests[1].signal);
  assert.deepEqual(next.cancelled, [requests[1].signal.reason]);
  assertReleased(first, requests[0].signal);
  assertReleased(next, requests[1].signal);
  console.log("export continuation: fresh timeout; no restart");

  const failure = fixture({ error: { code: "AUTHORIZATION_DENIED", message: "Denied" } }, {
    stall: true, status: 403,
  });
  await assert.rejects(client(async () => failure.response).getBuildExport(), LaceTimeoutError);
  assert.equal(failure.cancelled.length, 1);
  assert.equal(failure.body.locked, false);
  console.log("HTTP 403 envelope: timed out during body read");

  const malformed = new Response("{");
  await assert.rejects(client(async () => malformed).getPage("home"), LaceContractError);
  assert.equal(malformed.body.locked, false);
  console.log("malformed JSON: still a contract error");

  const caller = new AbortController();
  const success = fixture(page);
  const unchanged = new Response(null, { status: 304, headers: { etag } });
  unchanged.json = () => assert.fail("304 attempted to read its body");
  const signals = [];
  const successful = client(async (url, { headers, signal }) => {
    signals.push(signal);
    if (url.pathname.endsWith("/build-export")) {
      assert.equal(headers.get("if-none-match"), etag);
      return unchanged;
    }
    return success.response;
  });
  const timers = new Set();
  const { setTimeout, clearTimeout } = globalThis;
  globalThis.setTimeout = (...args) => {
    const timer = setTimeout(...args);
    timers.add(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    timers.delete(timer);
    clearTimeout(timer);
  };
  try {
    assert.deepEqual(await successful.getPage("home", { signal: caller.signal }), page);
    assert.deepEqual(await successful.getBuildExport({ etag, signal: caller.signal }), { changed: false, etag });
    assert.equal(timers.size, 0);
  } finally {
    Object.assign(globalThis, { setTimeout, clearTimeout });
    for (const timer of timers) clearTimeout(timer);
  }
  assertReleased(success, signals[0], caller);
  assert.equal(getEventListeners(signals[1], "abort").length, 0);
  assert.deepEqual(success.cancelled, []);
  caller.abort();
  await delay(timeoutMs * 2);
  assert.ok(signals.every((signal) => !signal.aborted));
  console.log("success and 304: timers/listeners cleared; reader released; late abort ignored");
};
try {
  await Promise.race([
    checks(),
    delay(3000, undefined, { signal: watchdog.signal }).then(() => assert.fail("probe timed out")),
  ]);
} finally {
  watchdog.abort();
}
NODE
```

## Completion checks

- `pnpm --filter @lacecms/sdk test` passed all 127 existing tests in 9 files.
- `pnpm exec turbo run build --filter=@lacecms/sdk` passed and rebuilt the SDK.
- `pnpm typecheck` passed all 38 Turbo tasks and workspace config typechecking.
- `pnpm lint` passed all 22 Turbo tasks and the repository checks.
- `pnpm format:check` passed for all 2,664 matched files.
- `pnpm exec openspec validate cover-sdk-response-body-cancellation --type change --strict`
  passed.
