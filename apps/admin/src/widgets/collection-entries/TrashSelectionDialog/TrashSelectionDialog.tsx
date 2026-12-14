import { MAX_PUBLICATION_SELECTION } from "@lacecms/content";
import type { TrashReviewDto } from "@lacecms/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { refreshTrashState } from "../../../entities/content/index.js";
import { useCan, useSessionRecovery } from "../../../entities/session/index.js";
import { errorDescription, useAdminClient } from "../../../shared/api/index.js";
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
import { Input } from "../../../shared/ui/Input/index.js";
import { useTrashSubmission } from "../useTrashSubmission.js";

type RetainedReview = Extract<TrashReviewDto, { action: "restore" | "purge" }>;
type Row = RetainedReview["rows"][number] & { modelLabel?: string };
type Props = {
  onAccepted(): void;
  retry?: boolean;
} & ({ action: "empty"; total: number } | { action: "restore" | "purge"; rows: readonly Row[] });

function matches(data: TrashReviewDto, props: Props) {
  if (!data.total || data.action !== props.action) return false;
  if (props.action === "empty") return props.total === data.total;
  if (data.action === "empty") return false;
  const rows = new Map(props.rows.map((row) => [row.entryId, row]));
  if (rows.size !== data.total || data.rows.length !== data.total) return false;
  return data.rows.every((row) => {
    const saved = rows.get(row.entryId);
    rows.delete(row.entryId);
    return (
      saved &&
      row.expectedRevision === saved.expectedRevision &&
      row.modelKey === saved.modelKey &&
      saved.title === row.title
    );
  });
}

export function TrashSelectionDialog(props: Props) {
  const { action, retry, onAccepted } = props;
  const client = useAdminClient();
  const cache = useQueryClient();
  const canPurge = useCan("content:purge");
  const [open, setOpen] = useState(false);
  const [challenge, setChallenge] = useState("");
  const review = useMutation({
    mutationFn: async () => {
      const result = await client.reviewTrashGroup(
        props.action === "empty"
          ? { action: "empty" }
          : {
              action: props.action,
              selection: props.rows.map(({ entryId, expectedRevision }) => ({
                entryId,
                expectedRevision,
              })),
            },
      );
      if (!matches(result, props))
        throw new Error("Trash changed. Cancel and review the current entries again.");
      return result;
    },
    onError: () => refreshTrashState(cache),
  });
  const { submit, onCloseAutoFocus } = useTrashSubmission(() => {
    setOpen(false);
    onAccepted();
  });
  useSessionRecovery(review.error);
  const permanent = action !== "restore";
  if (permanent && !canPurge) return null;
  const total = props.action === "empty" ? props.total : props.rows.length;
  const disabled = total === 0 || (action !== "empty" && total > MAX_PUBLICATION_SELECTION);
  const label =
    action === "restore"
      ? "Restore selected"
      : action === "empty"
        ? "Empty trash"
        : "Delete selected permanently";
  const changed = review.data && !matches(review.data, props);
  const ready =
    review.data &&
    !disabled &&
    !changed &&
    !submit.isPending &&
    !submit.isError &&
    (!permanent || challenge === "DELETE");
  const entries = total === 1 ? "1 entry" : `${total} entries`;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (submit.isPending) return;
        setOpen(next);
        setChallenge("");
        submit.reset();
        review.reset();
        if (next) review.mutate();
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className={permanent ? "text-destructive" : undefined}
          disabled={disabled}
        >
          {retry ? (permanent ? "Review failed deletions" : "Review failed restores") : label}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}
        showCloseButton={!submit.isPending}
      >
        <DialogHeader>
          <DialogTitle>{label}?</DialogTitle>
          <DialogDescription>
            {action === "empty"
              ? `Permanently delete all ${entries} in Trash across all collections on this site, regardless of filters. You cannot undo this action.`
              : permanent
                ? `Permanently delete ${entries} from Trash. You cannot undo this action.`
                : `Restore ${entries} as saved drafts. They will stay unpublished.`}
          </DialogDescription>
        </DialogHeader>
        {review.isPending && <p role="status">Checking Trash…</p>}
        {props.action !== "empty" && (
          <ul className="grid gap-1 text-sm wrap-anywhere">
            {props.rows.map((row) => (
              <li key={row.entryId}>
                <strong>{row.title}</strong> · {row.modelLabel ?? row.modelKey} · Revision{" "}
                {row.expectedRevision}
              </li>
            ))}
          </ul>
        )}
        {permanent && (
          <label className="grid gap-2 text-sm">
            <span>
              Type <strong>DELETE</strong> to confirm.
            </span>
            <Input
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={challenge}
              onChange={(event) => setChallenge(event.currentTarget.value)}
              disabled={submit.isPending || submit.isError}
            />
          </label>
        )}
        {(submit.error || review.error) && (
          <ErrorState description={errorDescription(submit.error ?? review.error)} />
        )}
        {(changed || submit.isError) && (
          <p role="alert">Cancel and review the current entries again.</p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button disabled={submit.isPending} variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant={permanent ? "destructive" : "default"}
            disabled={!ready}
            onClick={() => {
              if (ready && review.data)
                submit.mutate({
                  reviewId: review.data.reviewId,
                  confirmed: true,
                  ...(permanent && { confirmation: "DELETE" as const }),
                });
            }}
          >
            {submit.isPending ? "Submitting…" : label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
