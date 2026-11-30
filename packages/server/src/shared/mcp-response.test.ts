import { expect, test, vi } from "vitest";
import { withMcpCompletion } from "./mcp-response.js";

test("forwards streamed bytes before the MCP exchange completes", async () => {
  const complete = vi.fn();
  const finish = Promise.withResolvers<void>();
  const chunk = new TextEncoder().encode("data: tool result\n\n");
  const response = withMcpCompletion(
    new Response(
      new ReadableStream({
        async start(controller) {
          controller.enqueue(chunk);
          await finish.promise;
          controller.close();
        },
      }),
      { headers: { "content-type": "text/event-stream", "x-request-id": "example" } },
    ),
    [],
    complete,
  );
  const reader = response.body!.getReader();
  expect(response.headers.get("x-request-id")).toBe("example");
  expect(await reader.read()).toEqual({ done: false, value: chunk });
  expect(complete).not.toHaveBeenCalled();
  finish.resolve();
  expect((await reader.read()).done).toBe(true);
  expect(complete).toHaveBeenCalledOnce();
});

test("cancels upstream and waits for a tool that already started", async () => {
  const complete = vi.fn();
  const cancelled = Promise.withResolvers<void>();
  const tool = Promise.withResolvers<void>();
  const upstream = new Response(new ReadableStream({ cancel: () => cancelled.resolve() }));
  const response = withMcpCompletion(upstream, [tool.promise], complete);
  const cancellation = response.body!.cancel();
  await cancelled.promise;
  expect(complete).not.toHaveBeenCalled();
  tool.resolve();
  await cancellation;
  expect(complete).toHaveBeenCalledOnce();
});
