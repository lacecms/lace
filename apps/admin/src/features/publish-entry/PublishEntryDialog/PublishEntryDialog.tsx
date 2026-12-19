import type { RefObject } from "react";
import { localInstant } from "../schedule-time.js";
import { ReleaseMinute } from "./ReleaseMinute.js";
import { modelKindDescriptor } from "@lacecms/content";
import type { PublicationScheduleDto, ContentModelDto } from "@lacecms/contracts";
import { Send } from "lucide-react";
import { Button } from "../../../shared/ui/Button/index.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../../shared/ui/Dialog/index.js";

function focusFailure(element: HTMLParagraphElement | null) {
  element?.focus();
}

interface ScheduleReview {
  mode: "now" | "schedule" | "cancel" | "retry";
  failure: string | undefined;
  retry: (() => void) | undefined;
  retryTime: string | null | undefined;
  canCancel: boolean;
  onCancel: () => void;
  returnFocus: RefObject<HTMLElement | null>;
  onMode: (mode: "now" | "schedule") => void;
  sample: (PublicationScheduleDto & { receivedAt: number }) | undefined;
  conflict: boolean;
  draftPath: string | undefined;
  routed: boolean;
  onSchedule: (iso: string) => void;
  disabled: boolean;
}

function Review({
  review,
  global,
  revision,
  dirty,
}: {
  review: ScheduleReview;
  global: boolean;
  revision: number;
  dirty: boolean;
}) {
  const item = review.sample?.schedule;
  const available = !review.conflict && !dirty && review.sample?.intakeEnabled;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Schedule publication</DialogTitle>
        <DialogDescription>
          Review saved revision {revision}. Execution may be delayed. The site updates after a
          successful build and deployment.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 text-sm">
        {item && (
          <p>
            This replaces the{" "}
            {item.state === "pending"
              ? "appointment"
              : item.state === "current"
                ? "already current result"
                : item.state + " result"}{" "}
            scheduled by {item.scheduler.displayName} for {localInstant(item.requestedAt)}.
          </p>
        )}
        <p>
          {global
            ? "This global affects pages that use it."
            : !review.routed
              ? "This record can appear on other pages."
              : `The draft path${review.draftPath ? " " + review.draftPath : ""} is provisional. Lace rechecks it at execution without reserving it.`}
        </p>
        <p>
          Later saves by editors, imports and MCP count even after the requested time if execution
          is delayed. Unsaved edits stay private.
        </p>
        {review.conflict ? (
          <p role="alert">Resolve the draft conflict before scheduling.</p>
        ) : dirty ? (
          <p role="status">
            Close this dialog and save your changes separately. Then review the saved revision.
          </p>
        ) : !review.sample?.intakeEnabled ? (
          <p role="status">Scheduling is unavailable.</p>
        ) : null}
      </div>
      {available && review.sample ? (
        <ReleaseMinute
          sample={review.sample}
          disabled={review.disabled}
          onSchedule={review.onSchedule}
        />
      ) : (
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
        </DialogFooter>
      )}
    </>
  );
}

/**
 * Asks the administrator to confirm publishing the current draft. With unsaved
 * changes the action becomes "Save and publish": the caller saves first and
 * publishes the saved revision. A global is site content without a path that
 * every page may show, so its confirmation names that reach instead.
 */
export function PublishEntryDialog({
  review,
  scheduled = false,
  disabled,
  kind,
  onConfirm,
  onOpenChange,
  open,
  pending,
  publicPath,
  revision,
  unsavedChanges = false,
}: {
  readonly review?: ScheduleReview | undefined;
  readonly scheduled?: boolean;
  readonly disabled: boolean;
  readonly kind?: ContentModelDto["kind"] | undefined;
  readonly onConfirm: () => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
  readonly pending: boolean;
  readonly publicPath?: string | undefined;
  readonly revision?: number | undefined;
  readonly unsavedChanges?: boolean;
}) {
  const global =
    kind !== undefined && modelKindDescriptor(kind).delivery.publicFamily === "globals";
  const subject = global ? "this site content" : "this entry";
  const target = global || publicPath === undefined ? "" : ` at ${publicPath}`;
  const reach = global ? " It affects every page that shows it after the next site build." : "";
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogTrigger asChild>
        <Button disabled={disabled}>
          <Send aria-hidden="true" />
          {unsavedChanges ? "Save and publish" : "Publish"}
        </Button>
      </DialogTrigger>
      <DialogContent
        onCloseAutoFocus={(event) => {
          const trigger = review?.returnFocus.current;
          if (!trigger) return;
          event.preventDefault();
          if (trigger.isConnected && !trigger.matches(":disabled")) trigger.focus();
          else document.getElementById("entry-publication")?.focus();
        }}
        className="max-h-[90dvh] overflow-y-auto"
      >
        {review && (review.failure || review.mode === "retry") ? (
          <>
            <DialogHeader>
              <DialogTitle>Publication schedule</DialogTitle>
              <DialogDescription>
                {review.retryTime === null
                  ? "Retry the original cancellation, even if the schedule has changed."
                  : review.retryTime
                    ? `Retry the original request for ${localInstant(review.retryTime)} with the same saved revision and consent to publish later saves.`
                    : "Review the request before continuing."}
              </DialogDescription>
            </DialogHeader>
            {review.failure && (
              <p className="text-sm text-destructive" tabIndex={-1} role="alert" ref={focusFailure}>
                {review.failure}
              </p>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Back to entry</Button>
              </DialogClose>
              {review.retry && (
                <Button disabled={disabled} onClick={review.retry}>
                  Retry exact request
                </Button>
              )}
            </DialogFooter>
          </>
        ) : (
          <>
            {review && review.mode !== "cancel" && (
              <fieldset disabled={disabled} className="flex flex-wrap gap-4 pr-6 text-sm">
                <legend className="sr-only">Publication timing</legend>
                <label className="flex items-center gap-2">
                  <input
                    className="accent-primary"
                    name="timing"
                    type="radio"
                    checked={review.mode === "now"}
                    onChange={() => review.onMode("now")}
                  />
                  Publish now
                </label>
                <label className="flex items-center gap-2">
                  <input
                    className="accent-primary"
                    name="timing"
                    type="radio"
                    disabled={!review.sample?.intakeEnabled}
                    checked={review.mode === "schedule"}
                    onChange={() => review.onMode("schedule")}
                  />
                  Schedule for later
                </label>
                {!review.sample?.intakeEnabled && (
                  <span className="text-muted-foreground">
                    {review.sample
                      ? "New schedules are paused."
                      : "Schedule information unavailable."}
                  </span>
                )}
              </fieldset>
            )}
            {review?.mode === "cancel" ? (
              <>
                <DialogHeader>
                  <DialogTitle>Cancel scheduled publication?</DialogTitle>
                  <DialogDescription>
                    {review.canCancel && review.sample?.schedule
                      ? `Cancel the publication scheduled by ${review.sample.schedule.scheduler.displayName} for ${localInstant(review.sample.schedule.requestedAt)}? Your draft, unsaved edits and live content stay unchanged.`
                      : "The schedule changed or is unavailable. Close and review the current appointment."}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Go back</Button>
                  </DialogClose>
                  <Button
                    disabled={!review.canCancel || review.disabled}
                    variant="destructive"
                    onClick={review.onCancel}
                  >
                    Confirm cancellation
                  </Button>
                </DialogFooter>
              </>
            ) : review?.mode === "schedule" && revision !== undefined ? (
              <Review
                key={JSON.stringify([review.sample?.version, revision])}
                review={review}
                revision={revision}
                dirty={unsavedChanges}
                global={global}
              />
            ) : (
              <>
                <DialogHeader>
                  <DialogTitle>
                    {unsavedChanges ? `Save and publish ${subject}?` : `Publish ${subject}?`}
                  </DialogTitle>
                  <DialogDescription>
                    {unsavedChanges
                      ? `Your unsaved changes are saved as a new draft revision, which then becomes the public version${target}.${reach} If the draft cannot be saved, nothing is published.`
                      : `${revision === undefined ? "The current draft" : `Draft revision ${revision}`} becomes the public version${target}.${reach} A later draft save will not change it.`}
                    {scheduled && " Publishing now cancels the scheduled publication."}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <Button disabled={pending} onClick={onConfirm}>
                    {pending
                      ? "Publishing…"
                      : unsavedChanges
                        ? "Save and publish"
                        : "Confirm publication"}
                  </Button>
                </DialogFooter>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
