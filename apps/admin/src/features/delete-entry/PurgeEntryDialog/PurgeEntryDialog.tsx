import type { TrashListPageDto } from "@lacecms/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { refreshTrashState } from "../../../entities/content/index.js";
import {
  useCan,
  useSession,
  useSessionRecovery,
  useSessionSource,
} from "../../../entities/session/index.js";
import {
  AdminClientError,
  errorDescription,
  technicalDetails,
  useAdminClient,
} from "../../../shared/api/index.js";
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
import { ErrorState } from "../../../shared/ui/ErrorState/index.js";
import { Textarea } from "../../../shared/ui/Textarea/index.js";
import { toast } from "../../../shared/ui/Toaster/index.js";

type RetainedEntry = TrashListPageDto["items"][number];

export function PurgeEntryDialog({
  item,
  disabled,
  onRemoved,
}: {
  readonly item: RetainedEntry;
  readonly disabled: boolean;
  readonly onRemoved: () => void;
}) {
  const permitted = useCan("content:purge");
  const actor = useSession();
  const source = useSessionSource();
  const client = useAdminClient();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const removed = useRef(false);
  const { entryId, revision, title, modelKey } = item;
  const purge = useMutation({
    mutationFn: () => client.purgeTrashEntry(entryId, revision, confirmation),
    onSuccess: async () => {
      if ((await source.get())?.id !== actor.id) return;
      removed.current = true;
      setOpen(false);
      toast.success(`Permanently deleted “${title}”.`);
      refreshTrashState(cache, modelKey, entryId);
    },
    onError: async (error) => {
      if ((await source.get())?.id !== actor.id) return;
      if (error instanceof AdminClientError && (error.status === 404 || error.status === 409)) {
        removed.current = true;
        setOpen(false);
        toast.error("This entry changed or left Trash. Review the refreshed list before deleting.");
        refreshTrashState(cache, modelKey, entryId);
      }
    },
  });
  useSessionRecovery(purge.error);
  if (!permitted) return null;
  const ready = confirmation === title && !disabled && !purge.isPending;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (purge.isPending) return;
        if (next) {
          removed.current = false;
          setConfirmation("");
          purge.reset();
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button
          aria-label={`Delete permanently “${title}”`}
          disabled={disabled || purge.isPending}
          variant="ghost"
          className="text-destructive"
        >
          Delete permanently
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={!purge.isPending}
        onCloseAutoFocus={(event) => {
          if (removed.current) {
            event.preventDefault();
            onRemoved();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Delete permanently?</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            This will permanently delete the saved draft from {item.modelLabel}. You cannot undo
            this action.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) purge.mutate();
          }}
        >
          <label className="grid min-w-0 gap-2 text-sm">
            <span>
              Type <strong className="whitespace-pre-wrap wrap-anywhere">{title}</strong> exactly to
              confirm.
            </span>
            <Textarea
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              rows={2}
              value={confirmation}
              disabled={purge.isPending}
              onChange={(event) => setConfirmation(event.currentTarget.value)}
            />
          </label>
          {purge.error ? (
            <ErrorState
              description={errorDescription(purge.error)}
              technicalDetails={technicalDetails(purge.error)}
            />
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button disabled={purge.isPending} variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={!ready}>
              {purge.isPending ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
