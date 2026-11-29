import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, test } from "vitest";
import { NativeSelect } from "./index.js";

test("keeps the label and submitted value of a native select", async () => {
  const user = userEvent.setup();
  render(
    <form aria-label="Entry order">
      <label>
        Sort by
        <NativeSelect defaultValue="title" name="order">
          <option value="title">Title</option>
          <option value="updated">Updated</option>
        </NativeSelect>
      </label>
    </form>,
  );

  const select = screen.getByRole("combobox", { name: "Sort by" });
  expect(select).toHaveValue("title");
  await user.selectOptions(select, "updated");
  const form = screen.getByRole<HTMLFormElement>("form", { name: "Entry order" });
  expect(new FormData(form).get("order")).toBe("updated");
});
