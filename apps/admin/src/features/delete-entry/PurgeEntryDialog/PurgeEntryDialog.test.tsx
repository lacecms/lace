import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderInRouter, stubClient } from "../../../app/testing/index.js";
import { AdminClientError, adminQueryKeys } from "../../../shared/api/index.js";
import { PurgeEntryDialog } from "./index.js";

const item = {
  entryId: "inactive",
  title: "A Saved  Title",
  modelKey: "posts",
  modelLabel: "Posts",
  revision: 9,
  deletedAt: "2026-03-01T10:00:00.000Z",
  deletedBy: { displayName: "User", id: "u" },
  purgeAt: null,
};

test("a session with write but no purge authority has no permanent action", async () => {
  renderInRouter(
    <div>
      Writer
      <PurgeEntryDialog item={item} disabled={false} onRemoved={vi.fn()} />
    </div>,
    {
      session: { id: "user", role: "admin", permissions: ["content:read", "content:write"] },
    },
  );
  await screen.findByText("Writer");
  expect(screen.queryByRole("button")).toBeNull();
});

test("exact title and revision are required, cancellation resets confirmation and returns focus", async () => {
  const user = userEvent.setup();
  const onRemoved = vi.fn();
  const pending = Promise.withResolvers<void>();
  const purgeTrashEntry = vi.fn(() => pending.promise);
  const { queryClient } = renderInRouter(
    <PurgeEntryDialog item={item} disabled={false} onRemoved={onRemoved} />,
    {
      client: stubClient({ purgeTrashEntry }),
      session: { id: "purger", role: "admin" },
    },
  );
  queryClient.setQueryData(adminQueryKeys.mediaDetail("cover"), {});
  queryClient.setQueryData(adminQueryKeys.trashCount("purger"), 1);
  const trigger = await screen.findByRole("button", { name: /Delete permanently.*A Saved/ });
  trigger.focus();
  await user.keyboard("{Enter}");
  const dialog = within(await screen.findByRole("dialog", { name: "Delete permanently?" }));
  expect(dialog.getByText(/cannot undo/)).toBeVisible();
  const submit = dialog.getByRole("button", { name: "Delete permanently" });
  const input = dialog.getByRole("textbox", { name: /Type A Saved Title exactly/ });
  expect(submit).toBeDisabled();
  for (const wrong of [item.title.toLowerCase(), "A Saved Title", item.title + " "]) {
    await user.clear(input);
    await user.type(input, wrong);
    expect(submit).toBeDisabled();
  }
  await user.clear(input);
  await user.type(input, item.title);
  expect(submit).toBeEnabled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(purgeTrashEntry).not.toHaveBeenCalled();
  await user.click(trigger);
  const fresh = within(await screen.findByRole("dialog"));
  expect(fresh.getByRole("textbox")).toHaveValue("");
  await user.type(fresh.getByRole("textbox"), item.title);
  await user.click(fresh.getByRole("button", { name: "Delete permanently" }));
  expect(purgeTrashEntry).toHaveBeenCalledExactlyOnceWith(item.entryId, 9, item.title);
  expect(fresh.getByRole("button", { name: "Deleting…" })).toBeDisabled();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toBeVisible();
  pending.resolve();
  await waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
  expect(queryClient.getQueryState(adminQueryKeys.mediaDetail("cover"))?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(adminQueryKeys.trashCount("purger"))?.isInvalidated).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("server denial keeps the error in the dialog without reporting a removal", async () => {
  const user = userEvent.setup();
  const onRemoved = vi.fn();
  const purgeTrashEntry = vi
    .fn()
    .mockRejectedValue(
      new AdminClientError({ message: "Permission denied", status: 403, requestId: "req-denied" }),
    );
  renderInRouter(<PurgeEntryDialog item={item} disabled={false} onRemoved={onRemoved} />, {
    session: { id: "purger", role: "admin" },
    client: stubClient({ purgeTrashEntry }),
  });
  await user.click(await screen.findByRole("button", { name: /Delete permanently/ }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByRole("textbox"), item.title);
  await user.click(dialog.getByRole("button", { name: "Delete permanently" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("Permission denied");
  expect(dialog.getByRole("alert")).toHaveTextContent("req-denied");
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(onRemoved).not.toHaveBeenCalled();
});
