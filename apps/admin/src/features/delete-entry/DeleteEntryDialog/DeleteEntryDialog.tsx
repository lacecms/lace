import {
  useLinkImpactReview,
  LinkImpactReview,
  isLinkImpactChanged,
  isReferenceImpactChanged,
  ReferenceImpactReview,
  useReferenceImpactReview,
} from "../../../entities/content/index.js";
import { useMutation } from "@tanstack/react-query";
import { type RefObject, useRef } from "react";
import { errorDescription, technicalDetails, useAdminClient } from "../../../shared/api/index.js";
import { Button } from "../../../shared/ui/Button/index.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../shared/ui/Dialog/index.js";
import { ErrorState } from "../../../shared/ui/ErrorState/index.js";
import { useTrashFeedback } from "../useTrashFeedback.js";

/** Menus open this dialog. Cancellation returns focus to the trigger.
 * After a move the trigger is gone, so the collection takes focus.
 */
export function DeleteEntryDialog({
  scheduled = false,
  entryId,
  expectedRevision,
  modelKey,
  onDeleted,
  onOpenChange,
  open,
  published,
  returnFocus,
  title,
  unsavedChanges = false,
}: {
  readonly scheduled?: boolean;
  readonly entryId: string;
  readonly expectedRevision: number;
  readonly modelKey: string;
  readonly onDeleted?: () => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
  readonly published: boolean;
  readonly returnFocus?: RefObject<HTMLElement | null>;
  readonly title: string;
  readonly unsavedChanges?: boolean;
}) {
  const client = useAdminClient();
  const feedback = useTrashFeedback();
  const impact = useLinkImpactReview(entryId, "delete", open);
  const references = useReferenceImpactReview(entryId, "delete", open);
  const deleted = useRef(false);
  const remove = useMutation({
    mutationFn: (input: Parameters<typeof client.deleteEntry>) => client.deleteEntry(...input),
    onError: (error) => {
      if (isLinkImpactChanged(error)) impact.refresh();
      if (isReferenceImpactChanged(error)) references.refresh();
    },
    onSuccess: (revision) => {
      deleted.current = true;
      onOpenChange(false);
      return feedback.moved(modelKey, entryId, title, revision);
    },
  });
  const confirmed = impact.ready && references.ready;
  return (
    <Dialog
      onOpenChange={(next) => {
        if (remove.isPending) return;
        onOpenChange(next);
        if (!next) remove.reset();
      }}
      open={open}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={!remove.isPending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (deleted.current) {
            deleted.current = false;
            onDeleted?.();
            return;
          }
          returnFocus?.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Move to trash?</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            Only the latest saved draft of “{title}” can be restored.
            {unsavedChanges && " Your unsaved changes will be lost."}
            {published &&
              " The publication will disappear from the site after the next build. If you restore the draft, publish it again to put it back on the site."}
            {scheduled && " Moving to trash cancels the scheduled publication."}
          </DialogDescription>
        </DialogHeader>
        <LinkImpactReview review={impact} />
        <ReferenceImpactReview review={references} onNavigate={() => onOpenChange(false)} />
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!confirmed || remove.isPending) return;
            const input = [entryId, expectedRevision, impact.acknowledgment] as const;
            remove.mutate(
              references.acknowledgment ? [...input, references.acknowledgment] : [...input],
            );
          }}
        >
          {remove.error === null ? undefined : (
            <ErrorState
              description={errorDescription(remove.error)}
              technicalDetails={technicalDetails(remove.error)}
            />
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button disabled={remove.isPending} type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button disabled={!confirmed || remove.isPending} type="submit" variant="destructive">
              {remove.isPending ? "Moving…" : "Move to trash"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
