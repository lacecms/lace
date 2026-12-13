import { MAX_PUBLICATION_SELECTION } from "@lacecms/content";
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
import {
  useCollectionSelection,
  type CollectionSelectionControls,
} from "../collection-selection.js";
import { TrashResults } from "../TrashResults/index.js";
import { MoveSelectionDialog } from "../MoveSelectionDialog/index.js";
import { PublicationResults } from "./PublicationResults.js";

interface Props {
  items: readonly ContentEntrySummaryDto[];
  label: string;
  modelKey: string;
  busy: boolean;
  queryIdentity: string;
  group?: string | undefined;
  onGroupChange?: ((group?: string) => void) | undefined;
  children(selection?: CollectionSelectionControls): ReactNode;
}

export function CollectionPublication(props: Props) {
  const canWrite = useCan("content:write");
  const canPublish = useCan("content:publish");
  return canWrite || canPublish ? (
    <CollectionActions key={canPublish ? props.group : undefined} {...props} />
  ) : (
    props.children()
  );
}

function CollectionActions({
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
  const canWrite = useCan("content:write");
  const canPublish = useCan("content:publish");
  const storageKey = publicationStorageKey(actor.id, modelKey);
  const checkpoint = usePublicationCheckpoint(canPublish ? storageKey : undefined);
  const pending = checkpoint && "request" in checkpoint ? checkpoint : undefined;
  const groupId =
    (canPublish ? group : undefined) ??
    (checkpoint && "groupId" in checkpoint ? checkpoint.groupId : undefined);
  useEffect(() => {
    if (!group && groupId) onGroupChange?.(groupId);
  }, [group, groupId, onGroupChange]);
  const config = useQuery({
    queryKey: ["admin", "publication-config", actor.id],
    queryFn: client.loadPublicationGroupConfig,
    enabled: canPublish,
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

  const outcomes = new Map(results.data?.items.map((row) => [row.entryId, row]));
  const { ids, eligible, toggle, queryChanged, reset } = useCollectionSelection(
    items,
    canPublish,
    outcomes,
    queryIdentity,
  );
  const [open, setOpen] = useState(false);
  if (queryChanged && open) setOpen(false);
  const review = useMutation({
    mutationFn: async () => {
      const rows: { entryId: string; label: string; revision: number }[] = [];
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
        reset();
        setOpen(false);
        onGroupChange?.(receipt.groupId);
      },
    });
  }
  useSessionRecovery(config.error);
  useSessionRecovery(results.error);
  useSessionRecovery(review.error);
  useSessionRecovery(submit.error);
  const limit = config.data?.selectionLimit ?? 0;
  const available = canPublish && config.data?.available === true;
  const locked = busy || submit.isPending || !!pending || (!!groupId && !closedAt);
  const selectedRows = items.filter((row) => ids.has(row.id) && eligible.has(row.id));
  const selection =
    available || canWrite
      ? {
          ids,
          eligible,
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
    reset();
    onGroupChange?.();
  }
  return (
    <>
      {canPublish && config.error && (
        <ErrorState
          description={errorDescription(config.error)}
          technicalDetails={technicalDetails(config.error)}
          onRetry={() => void config.refetch()}
        />
      )}
      {canPublish && config.data?.available === false && (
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
      {canWrite && <TrashResults modelKey={modelKey} />}
      {selection && (items.length > 0 || ids.size > 0 || open) && (
        <div className="flex flex-wrap items-center gap-3">
          <span role="status">
            {ids.size} selected · Limit {available ? limit : MAX_PUBLICATION_SELECTION}
          </span>
          {canWrite && available && limit !== MAX_PUBLICATION_SELECTION && (
            <span>Move limit {MAX_PUBLICATION_SELECTION}</span>
          )}
          {canWrite && (
            <MoveSelectionDialog
              key={queryIdentity}
              label={label}
              modelKey={modelKey}
              rows={selectedRows}
              disabled={
                locked ||
                !ids.size ||
                ids.size > MAX_PUBLICATION_SELECTION ||
                ids.size !== selectedRows.length
              }
              onAccepted={() => {
                toggle([...ids], false);
              }}
            />
          )}
          {available && (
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
                    {label} · {review.data?.rows.length ?? ids.size} selected. Confirm the saved
                    draft revisions below.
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
          )}
        </div>
      )}
      {children(selection)}
    </>
  );
}
