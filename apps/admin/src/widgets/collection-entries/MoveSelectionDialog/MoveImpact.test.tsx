import { screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderInRouter, stubClient } from "../../../app/testing/index.js";
import type { AdminClient } from "../../../shared/api/index.js";
import { MoveImpact } from "./MoveImpact.js";

test("loads coherent impact details on demand without prompting for duplicate consent", async () => {
  const report = vi.fn();
  const linkImpact = vi.fn<AdminClient["linkImpact"]>(async () => ({
    mode: "sources",
    hasPublishedUsages: true,
    receipt: "links",
    sources: [
      {
        entryId: "source",
        snapshotId: "pub",
        title: "Referring page",
        modelKey: "pages",
        phase: "published",
        locations: [{ sourceKey: "$fields", area: "fields", pointer: "/url", delivered: true }],
      },
    ],
  }));
  renderInRouter(
    <ul>
      <MoveImpact
        row={{
          entryId: "post",
          modelKey: "posts",
          title: "Post",
          expectedRevision: 2,
          publishedSnapshotId: "snapshot",
          typedReferences: { publishedBlockerCount: 0, draftUseCount: 1, receipt: "refs" },
          urlLinks: {
            draftUseCount: 0,
            publishedHiddenCount: 0,
            publishedVisibleCount: 1,
            receipt: "links",
          },
        }}
        report={report}
        onNavigate={vi.fn()}
      />
    </ul>,
    {
      client: stubClient({
        linkImpact,
        referenceImpact: async () => ({
          mode: "sources",
          sources: [],
          hasPublishedBlockers: false,
          hasDraftUsages: true,
          receipt: "refs",
        }),
      }),
    },
  );
  const show = await screen.findByRole("button", { name: "Show impact for Post" });
  expect(linkImpact).not.toHaveBeenCalled();
  await userEvent.setup().click(show);
  expect(await screen.findByRole("link", { name: "Referring page" })).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(report).toHaveBeenCalledWith("post", true);
  await waitFor(() => expect(report).toHaveBeenLastCalledWith("post", false));
});
