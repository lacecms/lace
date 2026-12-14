import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useSessionRecovery } from "../../../entities/session/index.js";
import { adminQueryKeys, errorDescription, useAdminClient } from "../../../shared/api/index.js";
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
import { useTrashSubmission } from "../useTrashSubmission.js";
import { matchesSelection, moveConfirmation, type MoveCandidate } from "../move-review.js";
import { MoveImpact } from "./MoveImpact.js";

export function MoveSelectionDialog({
  disabled,
  label,
  modelKey,
  rows,
  retryIds,
  onAccepted,
}: {
  disabled: boolean;
  label: string;
  modelKey: string;
  rows: readonly MoveCandidate[];
  retryIds?: readonly string[];
  onAccepted(): void;
}) {
  const client = useAdminClient();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState(false);
  const [links, setLinks] = useState(false);
  const [blocked, setBlocked] = useState(new Set<string>());
  const report = useCallback((id: string, pending: boolean) => {
    setBlocked((previous) => {
      if (previous.has(id) === pending) return previous;
      const next = new Set(previous);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const refresh = () =>
    void cache.invalidateQueries({ queryKey: adminQueryKeys.modelEntries(modelKey) });
  const review = useMutation({
    mutationFn: async () => {
      const fresh: MoveCandidate[] = [];
      if (retryIds) {
        for (const id of retryIds) {
          const entry = await client.loadEntry(id);
          if (entry.model.key !== modelKey || entry.id !== id)
            throw new Error("The collection changed.");
          fresh.push({
            id,
            title: entry.draft.title,
            draftRevision: entry.draft.revision,
            publishedSnapshotId: entry.published?.id,
          });
        }
      }
      const selected = retryIds ? fresh : rows;
      const result = await client.reviewTrashGroup({
        action: "move",
        modelKey,
        selection: selected.map(({ id, draftRevision }) => ({
          entryId: id,
          expectedRevision: draftRevision,
        })),
      });
      if (result.action !== "move" || !matchesSelection(result, modelKey, selected))
        throw new Error("The entries changed. Cancel and review the current list again.");
      return result;
    },
    onError: refresh,
  });
  const { submit, onCloseAutoFocus } = useTrashSubmission(() => {
    setOpen(false);
    onAccepted();
  });
  useSessionRecovery(review.error);
  const data = review.data;
  const changed = data && (disabled || (!retryIds && !matchesSelection(data, modelKey, rows)));
  const confirmation = data && !changed && !blocked.size && moveConfirmation(data, drafts, links);
  const error = review.error ?? submit.error;
  const rejected = submit.isError;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (submit.isPending) return;
        setOpen(next);
        review.reset();
        submit.reset();
        setDrafts(false);
        setLinks(false);
        setBlocked(new Set());
        if (next) review.mutate();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          {retryIds ? "Review failed moves" : "Move to trash"}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}
        showCloseButton={!submit.isPending}
      >
        <DialogHeader>
          <DialogTitle>Move selected entries to trash?</DialogTitle>
          <DialogDescription>
            {label} · {data?.total ?? retryIds?.length ?? rows.length} selected. Only the latest
            saved draft of each entry can be restored.
          </DialogDescription>
        </DialogHeader>
        {review.isPending && <p role="status">Checking saved revisions and impact…</p>}
        {data && (
          <>
            <p>
              {data.draftCount} draft only · {data.publishedCount} published
            </p>
            {data.publishedCount > 0 && (
              <p>
                Publications will disappear from the site after the next build. Restored drafts must
                be published again.
              </p>
            )}
            {data.rows.some((row) => row.typedReferences.publishedBlockerCount > 0) && (
              <p>
                Entries with published references cannot move unless the referring entries move
                first. Other entries can still move.
              </p>
            )}
            <ul className="grid gap-3 text-sm">
              {data.rows.map((row) => (
                <MoveImpact
                  key={row.entryId}
                  row={row}
                  report={report}
                  onNavigate={() => setOpen(false)}
                />
              ))}
            </ul>
            {data.rows.some(
              (row) => row.urlLinks.draftUseCount || row.urlLinks.publishedHiddenCount,
            ) && <p>Draft and hidden links will remain for later repair.</p>}
            {data.rows.some((row) => row.typedReferences.draftUseCount > 0) && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={drafts}
                  disabled={submit.isPending || submit.isError}
                  onChange={(event) => setDrafts(event.currentTarget.checked)}
                />
                I understand that referring drafts will keep missing selections.
              </label>
            )}
            {data.rows.some((row) => row.urlLinks.publishedVisibleCount > 0) && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={links}
                  disabled={submit.isPending || submit.isError}
                  onChange={(event) => setLinks(event.currentTarget.checked)}
                />
                I understand that published links will stop navigating after the next site build.
              </label>
            )}
          </>
        )}
        {error && <ErrorState description={errorDescription(error)} />}
        {(changed || rejected) && (
          <p role="alert">Cancel and review the current entries again before moving them.</p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={submit.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={submit.isPending || rejected || !confirmation}
            onClick={() => {
              if (confirmation) submit.mutate(confirmation);
            }}
          >
            {submit.isPending ? "Submitting…" : "Move to trash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
