import { QueryClient, onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  appointment,
  draftEntry,
  logOut,
  noSchedule,
  renderRoute,
  staticSessionSource,
  stubClient,
} from "../../../app/testing/index.js";
import { adminQueryKeys, type AdminClient } from "../../../shared/api/index.js";

const key = adminQueryKeys.publicationSchedule("entry-1", "actor");
function mount(loadPublicationSchedule: AdminClient["loadPublicationSchedule"], read = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = renderRoute(
    "/content/posts/entry-1",
    staticSessionSource({ id: "actor", role: "admin", ...(!read ? { permissions: [] } : {}) }),
    stubClient({ loadPublicationSchedule, loadEntry: async (id) => ({ ...draftEntry, id }) }),
    { queryClient },
  );
  return { router, queryClient };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});
test("reads on entry and review open, focus and visibility return, including during a pause", async () => {
  const user = userEvent.setup();
  const read = vi.fn(async () => ({ ...noSchedule, intakeEnabled: false }));
  mount(read);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await user.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  expect(read).toHaveBeenCalledTimes(3);
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(4));
});
test("one visible minute per poll, never overlaps, suspends offline, hidden or on failure until recovery", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const delayed = Promise.withResolvers<typeof appointment>();
  const read = vi
    .fn<AdminClient["loadPublicationSchedule"]>(async () => noSchedule)
    .mockResolvedValueOnce(noSchedule)
    .mockReturnValueOnce(delayed.promise);
  const { queryClient } = mount(read);
  await screen.findByRole("button", { name: "Publish" });
  await waitFor(() => expect(queryClient.getQueryState(key)?.status).toBe("success"));
  const tick = async (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await tick(59999);
  expect(read).toHaveBeenCalledTimes(1);
  await tick(1);
  await tick(120000);
  expect(read).toHaveBeenCalledTimes(2);
  delayed.reject(new Error("offline"));
  await waitFor(() => expect(queryClient.getQueryState(key)?.status).toBe("error"));
  await tick(180000);
  expect(read).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(queryClient.getQueryState(key)?.status).toBe("success"));
  expect(read).toHaveBeenCalledTimes(3);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await tick(60000);
  visibility.mockReturnValue("visible");
  onlineManager.setOnline(false);
  await tick(60000);
  expect(read).toHaveBeenCalledTimes(3);
  onlineManager.setOnline(true);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(4));
});
test("aborts on navigation and late responses cannot populate another entry or survive logout", async () => {
  const delayed = Promise.withResolvers<typeof appointment>();
  const read = vi
    .fn<AdminClient["loadPublicationSchedule"]>(async () => noSchedule)
    .mockReturnValueOnce(delayed.promise);
  const { queryClient, router } = mount(read);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await act(async () => {
    await router.navigate({
      to: "/content/$modelKey/$entryId",
      params: { modelKey: "posts", entryId: "other" },
    });
  });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(read.mock.calls[0]![1]?.aborted).toBe(true);
  delayed.resolve(appointment);
  const other = adminQueryKeys.publicationSchedule("other", "actor");
  await waitFor(() => expect(queryClient.getQueryData(other)).toMatchObject(noSchedule));
  await logOut(userEvent.setup());
  await waitFor(() => expect(queryClient.getQueryData(other)).toBeUndefined());
  expect(queryClient.getQueryData(key)).toBeUndefined();
});
test("requires current read access", async () => {
  const read = vi.fn(async () => noSchedule);
  mount(read, false);
  await screen.findByRole("textbox", { name: "Title" });
  window.dispatchEvent(new Event("focus"));
  expect(read).not.toHaveBeenCalled();
});
