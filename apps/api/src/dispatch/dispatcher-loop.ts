export interface DispatchLoop {
  readonly close: () => Promise<void>;
}

/** One bounded sequential poller; a failure is logged and the next poll still runs. */
export function startDispatchLoop(input: {
  readonly duties: readonly (() => Promise<void>)[];
  readonly onError: (error: unknown) => void;
  readonly intervalMs?: number;
}): DispatchLoop {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current = Promise.resolve();
  const tick = () => {
    current = (async () => {
      for (const dispatch of input.duties) {
        if (stopped) break;
        try {
          await dispatch();
        } catch (error) {
          input.onError(error);
        }
      }
    })();
    void current.finally(() => {
      if (!stopped) timer = setTimeout(tick, input.intervalMs ?? 1_000);
    });
  };
  tick();
  return {
    close: async () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      await current;
    },
  };
}

/** Give appointments an independent timer and cancel selection before draining either loop. */
export function startMaintenance(
  input: Parameters<typeof startDispatchLoop>[0],
  poll?: (signal: AbortSignal) => Promise<unknown>,
): DispatchLoop {
  const controller = new AbortController();
  const maintenance = startDispatchLoop(input);
  const schedules =
    poll &&
    startDispatchLoop({
      duties: [
        async () => {
          await poll(controller.signal);
        },
      ],
      onError: () => console.error("Lace publication schedule poll failed."),
    });
  return {
    async close() {
      controller.abort();
      await Promise.all([maintenance.close(), schedules?.close()]);
    },
  };
}
