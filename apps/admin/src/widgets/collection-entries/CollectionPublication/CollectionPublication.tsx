import type { ContentEntrySummaryDto } from "@lacecms/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useCan, useSession, useSessionRecovery } from "../../../entities/session/index.js";
import {
  AdminClientError,
  adminQueryKeys,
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
import {
  publicationStorageKey,
  rememberPublication,
  usePublicationCheckpoint,
  type PendingPublication,
} from "../publication-recovery.js";
import { loadPublicationResults, publicationIssue, resultLabel } from "../publication-results.js";
import type { PublicationSelectionControls, ReviewedRow } from "../publication-selection.js";
import { PublicationResults } from "./PublicationResults.js";

interface Props {
  items: readonly ContentEntrySummaryDto[];
  label: string;
  modelKey: string;
  busy: boolean;
  queryIdentity: string;
  group?: string | undefined;
  onGroupChange?: ((group?: string) => void) | undefined;
  children(selection?: PublicationSelectionControls): ReactNode;
}

export function CollectionPublication(props: Props) {
  const authorized = useCan("content:publish");
  return authorized ? <AuthorizedPublication key={props.group} {...props} /> : props.children();
}

function AuthorizedPublication({
  items,
  label,
  modelKey,
  busy,
  queryIdentity,
  group,
  onGroupChange,
  children,
}: Props) {
  const client = useAdminClient();
  const cache = useQueryClient();
  const actor = useSession();
  const storageKey = publicationStorageKey(actor.id, modelKey);
  const checkpoint = usePublicationCheckpoint(storageKey);
  const pending = checkpoint && "request" in checkpoint ? checkpoint : undefined;
  const groupId = group ?? (checkpoint && "groupId" in checkpoint ? checkpoint.groupId : undefined);
  useEffect(() => {
    if (!group && groupId) onGroupChange?.(groupId);
  }, [group, groupId, onGroupChange]);
  const config = useQuery({
    queryKey: ["admin", "publication-config", actor.id],
    queryFn: client.loadPublicationGroupConfig,
  });
  const results = useQuery({
    queryKey: ["admin", "publication-group", actor.id, modelKey, groupId],
    queryFn: () => loadPublicationResults(client, modelKey, groupId!),
    enabled: !!groupId,
    refetchInterval: (query) => (query.state.data?.closedAt || query.state.error ? false : 2000),
    retry: false,
  });
  const closedAt = results.data?.closedAt;
  useEffect(() => {
    if (closedAt) {
      void cache.invalidateQueries({ queryKey: adminQueryKeys.modelEntries(modelKey) });
      void cache.invalidateQueries({ queryKey: adminQueryKeys.models });
      void cache.invalidateQueries({ queryKey: adminQueryKeys.builds });
    }
  }, [cache, closedAt, groupId, modelKey]);

  const [changes, setChanges] = useState(new Map<string, boolean>());
  const [open, setOpen] = useState(false);
  const [previousQuery, setPreviousQuery] = useState(queryIdentity);
  if (previousQuery !== queryIdentity) {
    setPreviousQuery(queryIdentity);
    setChanges(new Map());
    setOpen(false);
  }
  const outcomes = new Map(results.data?.items.map((row) => [row.entryId, row]));
  const ids = new Set(
    results.data?.items
      .filter((row) => row.state === "failed" || row.state === "pending")
      .map((row) => row.entryId),
  );
  for (const [id, checked] of changes) {
    if (checked && (outcomes.has(id) || items.some((row) => row.id === id))) ids.add(id);
    else ids.delete(id);
  }
  const review = useMutation({
    mutationFn: async () => {
      const rows: ReviewedRow[] = [];
      for (const id of ids) {
        const failed = outcomes.get(id);
        if (failed?.state === "failed") {
          try {
            const fresh = await client.loadEntry(id);
            if (fresh.model.key !== modelKey) throw new Error("The collection changed.");
            rows.push({ entryId: id, label: fresh.draft.title, revision: fresh.draft.revision });
          } catch (error) {
            if (error instanceof AdminClientError && error.status === 401) throw error;
            throw new Error(
              `Could not review ${resultLabel(failed)}. ${errorDescription(error)} Deselect this entry or try again.`,
            );
          }
        } else {
          const row = items.find((item) => item.id === id);
          if (!row)
            throw new Error("The list changed. Cancel and review the loaded entries again.");
          rows.push({ entryId: id, label: row.title, revision: row.draftRevision });
        }
      }
      return { rows, key: crypto.randomUUID() };
    },
  });
  const submit = useMutation({
    mutationFn: async (attempt: PendingPublication) => {
      rememberPublication(storageKey, attempt);
      const receipt = await client.submitPublicationGroup(modelKey, attempt.request, attempt.key);
      rememberPublication(storageKey, receipt);
      return receipt;
    },
  });
  function send(attempt: PendingPublication) {
    submit.mutate(attempt, {
      onSuccess: (receipt) => {
        setChanges(new Map());
        setOpen(false);
        onGroupChange?.(receipt.groupId);
      },
    });
  }
  useSessionRecovery(config.error);
  useSessionRecovery(results.error);
  useSessionRecovery(review.error);
  useSessionRecovery(submit.error);
  const toggle = (changed: readonly string[], checked: boolean) => {
    setChanges((previous) => {
      const next = new Map(previous);
      for (const id of changed) next.set(id, checked);
      return next;
    });
  };
  const limit = config.data?.selectionLimit ?? 0;
  const available = config.data?.available === true;
  const locked = busy || submit.isPending || !!pending || (!!groupId && !closedAt);
  const selection = available
    ? {
        ids,
        toggle,
        disabled: locked,
        issue: (id: string) => {
          const row = outcomes.get(id);
          return row?.state === "failed" ? publicationIssue(row) : undefined;
        },
      }
    : undefined;
  function dismiss() {
    if (pending || (checkpoint && "groupId" in checkpoint && checkpoint.groupId === groupId))
      rememberPublication(storageKey);
    setChanges(new Map());
    onGroupChange?.();
  }
  return (
    <>
      {config.error && (
        <ErrorState
          description={errorDescription(config.error)}
          technicalDetails={technicalDetails(config.error)}
          onRetry={() => void config.refetch()}
        />
      )}
      {config.data?.available === false && (
        <p>Bulk publication is unavailable on this installation.</p>
      )}
      {groupId && !results.data && !results.error && (
        <p role="status">Loading publication results…</p>
      )}
      {results.error && (
        <>
          <ErrorState
            description={errorDescription(results.error)}
            technicalDetails={technicalDetails(results.error)}
            onRetry={() => void results.refetch()}
          />
          {results.error instanceof AdminClientError && results.error.status === 404 && (
            <Button variant="outline" onClick={dismiss}>
              Dismiss unavailable results
            </Button>
          )}
        </>
      )}
      {results.data && (
        <PublicationResults
          key={groupId}
          modelKey={modelKey}
          result={results.data}
          selection={selection}
          dismiss={dismiss}
        />
      )}
      {pending && !open && !submit.isPending && (
        <div role="status">
          {Date.now() - pending.confirmedAt < 7 * 86400000 ? (
            <Button variant="outline" onClick={() => send(pending)}>
              Recover confirmed submission
            </Button>
          ) : (
            <p>
              The submission recovery window has expired. Review current drafts before publishing
              again.
            </p>
          )}
          <Button variant="ghost" onClick={dismiss}>
            Clear saved submission
          </Button>
        </div>
      )}
      {!open && submit.error && (
        <ErrorState
          description={errorDescription(submit.error)}
          technicalDetails={technicalDetails(submit.error)}
        />
      )}
      {available && (items.length > 0 || ids.size > 0 || open) && (
        <div className="flex flex-wrap items-center gap-3">
          <span role="status">
            {ids.size} selected · Limit {limit}
          </span>
          <Dialog
            open={open}
            onOpenChange={(next) => {
              if (submit.isPending) return;
              setOpen(next);
              submit.reset();
              if (next) review.mutate();
              else review.reset();
            }}
          >
            <DialogTrigger asChild>
              <Button variant="outline" disabled={locked || !ids.size || ids.size > limit}>
                Review publication
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Publish selected entries?</DialogTitle>
                <DialogDescription>
                  {label} · {review.data?.rows.length ?? ids.size} selected. Confirm the saved draft
                  revisions below.
                </DialogDescription>
              </DialogHeader>
              {review.isPending && <p role="status">Loading saved revisions…</p>}
              <ul className="max-h-60 overflow-y-auto">
                {review.data?.rows.map((row) => (
                  <li key={row.entryId}>
                    {row.label} · Revision {row.revision}
                  </li>
                ))}
              </ul>
              {(submit.error || review.error) && (
                <ErrorState
                  description={errorDescription(submit.error ?? review.error)}
                  technicalDetails={technicalDetails(submit.error ?? review.error)}
                />
              )}
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline" disabled={submit.isPending}>
                    Cancel
                  </Button>
                </DialogClose>
                <Button
                  disabled={submit.isPending || !review.data}
                  onClick={() =>
                    review.data &&
                    send({
                      key: review.data.key,
                      confirmedAt: Date.now(),
                      request: {
                        selection: review.data.rows.map(({ entryId, revision }) => ({
                          entryId,
                          revision,
                        })),
                      },
                    })
                  }
                >
                  Confirm publication
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}
      {children(selection)}
    </>
  );
}
