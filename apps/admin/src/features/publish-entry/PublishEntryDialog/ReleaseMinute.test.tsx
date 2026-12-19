import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../../shared/ui/Dialog/index.js";
import { ReleaseMinute } from "./ReleaseMinute.js";
afterEach(() => {
  vi.unstubAllEnvs();
});
test("a zone change alone clears a previously consented minute", () => {
  vi.stubEnv("TZ", "UTC");
  const submit = vi.fn();
  const sample = { now: "2027-01-01T10:00:00.000Z", receivedAt: performance.now() };
  const dialog = () => (
    <Dialog open>
      <DialogContent>
        <DialogTitle>Schedule</DialogTitle>
        <DialogDescription>Choose time</DialogDescription>
        <ReleaseMinute sample={sample} disabled={false} onSchedule={submit} />
      </DialogContent>
    </Dialog>
  );
  const view = render(dialog());
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2027-11-07" } });
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "01:30" } });
  fireEvent.click(screen.getByLabelText(/latest saved draft/));
  expect(screen.getByText("Confirm schedule")).toBeEnabled();
  vi.stubEnv("TZ", "America/New_York");
  view.rerender(dialog());
  expect(screen.getByLabelText(/latest saved draft/)).not.toBeChecked();
  expect(screen.getByText("Confirm schedule")).toBeDisabled();
  expect(submit).not.toHaveBeenCalled();
});
