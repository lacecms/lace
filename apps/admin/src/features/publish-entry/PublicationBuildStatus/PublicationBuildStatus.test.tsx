import { screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { renderInRouter, stubClient } from "../../../app/testing/index.js";
import { PublicationBuildStatus } from "./index.js";

test("a later accepted build covers the receipt without claiming deployment", async () => {
  const listBuilds = vi.fn(async () => ({
    items: [
      {
        id: "build",
        status: "accepted" as const,
        targetVersion: 5,
        requestedAt: new Date().toISOString(),
        requestedBy: "actor",
        reason: "publication",
      },
    ],
  }));
  renderInRouter(<PublicationBuildStatus change="published" targetVersion={4} />, {
    client: stubClient({ listBuilds }),
  });
  expect(await screen.findByText(/was accepted by the provider/u)).toBeVisible();
  expect(listBuilds).toHaveBeenCalledWith();
});
