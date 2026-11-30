/** Preserve SDK streaming and finish logging after the exchange and any started tool work. */
export function withMcpCompletion(
  response: Response,
  work: readonly Promise<void>[],
  complete: () => void,
): Response {
  const reader = response.body!.getReader();
  let completion: Promise<void> | undefined;
  const finish = () => (completion ??= Promise.allSettled(work).then(complete));
  return new Response(
    new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (!done) {
            controller.enqueue(value);
            return;
          }
        } catch (error) {
          await finish();
          controller.error(error);
          return;
        }
        await finish();
        controller.close();
      },
      async cancel(reason) {
        try {
          await reader.cancel(reason);
        } finally {
          await finish();
        }
      },
    }),
    response,
  );
}
