import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test } from "vitest";
import { draftEntry, renderInRouter, stubClient } from "../../../app/testing/index.js";
import { PublicationResults } from "./PublicationResults.js";

test("expands later diagnostics and resolves a prerequisite in its own collection", async () => {
  const user = userEvent.setup();
  const items = Array.from({ length: 21 }, (_, ordinal) => ({
    entryId: `entry-${ordinal}`,
    ordinal,
    label: `Post ${ordinal + 1}`,
    state: "failed" as const,
    revision: 1,
    reason: "REFERENCE_UNPUBLISHED",
    fieldPath: "/fields/author",
    blocker: ordinal === 20 ? "author" : null,
  }));
  renderInRouter(
    <PublicationResults
      result={{
        groupId: "one",
        closedAt: new Date().toISOString(),
        counts: { failed: 21, pending: 0, current: 0, published: 0 },
        receipt: null,
        items,
      }}
      modelKey="posts"
      dismiss={() => {}}
    />,
    {
      client: stubClient({
        loadEntry: async () => ({ ...draftEntry, model: { key: "authors", kind: "collection" } }),
      }),
    },
  );
  const list = within(await screen.findByRole("list", { name: "Entry results" }));
  expect(list.getAllByRole("listitem")).toHaveLength(20);
  await user.click(screen.getByRole("button", { name: "Show more results" }));
  expect(list.getAllByRole("listitem")).toHaveLength(21);
  expect(await list.findByRole("link", { name: /Review prerequisite/u })).toHaveAttribute(
    "href",
    "/content/authors/author",
  );
  expect(screen.getByText("No build requested.")).toBeVisible();
});
