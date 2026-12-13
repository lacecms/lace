import { MAX_PAGE_SIZE, MAX_PUBLICATION_SELECTION } from "@lacecms/content";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  finishTrashSubmission,
  forgetTrashGroups,
  refreshTrashState,
  useTrashCheckpoints,
} from "../../../entities/content/index.js";
import { useCan, useSession, useSessionRecovery } from "../../../entities/session/index.js";
import { PublicationBuildStatus } from "../../../features/publish-entry/index.js";
import { AdminClientError, errorDescription, useAdminClient } from "../../../shared/api/index.js";
import { Button } from "../../../shared/ui/Button/index.js";
import { CursorListActions } from "../../../shared/ui/CursorListActions/index.js";
import { ErrorState } from "../../../shared/ui/ErrorState/index.js";
import { MoveSelectionDialog } from "../MoveSelectionDialog/index.js";
import { TrashSelectionDialog } from "../TrashSelectionDialog/index.js";
import { outcomeLabel, progress } from "../trash-results.js";

export function TrashResults({ modelKey }: { modelKey?: string }) {
  const { id } = useSession();
  const checkpoints = useTrashCheckpoints(id);
  const writer = useCan("content:write");
  if (!writer) return null;
  return checkpoints.map(({ key, groupId }) => {
    const dismiss = () => forgetTrashGroups(id, key);
    return groupId ? (
      <Group key={key} groupId={groupId} modelKey={modelKey} dismiss={dismiss} />
    ) : (
      <Recover key={key} requestKey={key} dismiss={dismiss} />
    );
  });
}

function Recover({ requestKey, dismiss }: { requestKey: string; dismiss(): void }) {
  const client = useAdminClient();
  const cache = useQueryClient();
  const { id } = useSession();
  const query = useQuery({
    queryKey: ["admin", "trash-recovery", id, requestKey],
    queryFn: () => client.recoverTrashGroup(requestKey),
    retry: false,
  });
  useSessionRecovery(query.error);
  useEffect(() => {
    if (query.data) finishTrashSubmission(id, requestKey, query.data.groupId);
    if (query.error) refreshTrashState(cache);
  }, [cache, id, requestKey, query.data, query.error]);
  if (!query.error) return <p role="status">Recovering Trash results…</p>;
  return (
    <div>
      <ErrorState
        title="Could not confirm submission"
        description="The request may have been accepted. Check again before submitting another operation."
        onRetry={() => void query.refetch()}
      />
      <Button variant="ghost" onClick={dismiss}>
        Dismiss unavailable results
      </Button>
    </div>
  );
}

function Group({
  groupId,
  modelKey,
  dismiss,
}: {
  groupId: string;
  modelKey: string | undefined;
  dismiss(): void;
}) {
  const client = useAdminClient();
  const cache = useQueryClient();
  const { id } = useSession();
  const purge = useCan("content:purge");
  const [excluded, setExcluded] = useState(new Set<string>());
  const queryKey = ["admin", "trash-group", id, groupId];
  const query = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam }) => {
      const result = await client.loadTrashGroup(groupId, pageParam, MAX_PAGE_SIZE);
      if (result.groupId !== groupId) throw new Error("The requested results are unavailable.");
      return result;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: ({ state }) => (state.data?.pages[0]?.closedAt || state.error ? false : 2000),
    retry: false,
  });
  useSessionRecovery(query.error);
  const pages = query.data?.pages ?? [];
  const data = pages[0];
  const completed = data?.completed;
  const closed = data?.closedAt;
  useEffect(() => {
    if (completed || closed || query.error) refreshTrashState(cache);
  }, [cache, completed, closed, groupId, query.error]);

  const status = query.error instanceof AdminClientError ? query.error.status : undefined;
  if (!data || status === 403 || status === 404) {
    if (!query.error) return <p role="status">Loading Trash results…</p>;
    return (
      <div>
        <ErrorState
          description={errorDescription(query.error)}
          onRetry={() => void query.refetch()}
        />
        <Button variant="ghost" onClick={dismiss}>
          Dismiss unavailable results
        </Button>
      </div>
    );
  }
  const { action } = data;
  if (modelKey && (action !== "move" || data.items[0]?.modelKey !== modelKey)) return null;
  if ((action === "purge" || action === "empty") && !purge) return null;
  const items = pages.flatMap((page) => page.items);
  const failures = items.filter(
    (item) => item.status === "failed" && item.reason !== "ENTRY_MISSING",
  );
  const selected = failures.filter((item) => !excluded.has(item.entryId));
  const title = {
    move: "Move to trash",
    restore: "Restore",
    purge: "Delete permanently",
    empty: "Empty trash",
  }[action];
  const limit = MAX_PUBLICATION_SELECTION;
  const list = {
    query,
    invalidCursor: status === 422,
    restart: () => cache.resetQueries({ queryKey, exact: true }),
  };
  return (
    <section aria-label={title + " results"} className="grid min-w-0 gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0">{title} results</h2>
        {closed && (
          <Button variant="ghost" onClick={dismiss}>
            Dismiss results
          </Button>
        )}
      </div>
      <p role="status" className="m-0">
        {progress(data)}
      </p>
      {!closed && data.total > 0 && (
        <progress
          className="w-full"
          aria-label="Trash progress"
          value={data.completed}
          max={data.total}
        />
      )}
      <ol className="grid gap-2 text-sm wrap-anywhere">
        {items.map((item) => (
          <li key={item.ordinal} className="grid gap-1">
            <span>
              <strong>{item.title}</strong> · {item.modelKey} · Revision {item.expectedRevision}
            </span>
            <span className={item.status === "failed" ? "text-destructive" : undefined}>
              {outcomeLabel(item)}
            </span>
            {closed && item.status === "failed" && item.reason !== "ENTRY_MISSING" && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!excluded.has(item.entryId)}
                  onChange={(event) => {
                    const next = new Set(excluded);
                    if (event.currentTarget.checked) next.delete(item.entryId);
                    else next.add(item.entryId);
                    setExcluded(next);
                  }}
                />{" "}
                Include {item.title} in review
              </label>
            )}
          </li>
        ))}
      </ol>
      <CursorListActions list={list} label="Load more results" />
      {closed && failures.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {selected.length} selected · Limit {limit}
          </span>
          {action === "move" ? (
            <MoveSelectionDialog
              label={failures[0]!.modelKey}
              modelKey={failures[0]!.modelKey}
              rows={[]}
              retryIds={selected.map((row) => row.entryId)}
              disabled={!selected.length || selected.length > limit}
              onAccepted={() => setExcluded(new Set(failures.map((item) => item.entryId)))}
            />
          ) : (
            <TrashSelectionDialog
              action={action === "restore" ? "restore" : "purge"}
              retry
              rows={selected}
              onAccepted={() => setExcluded(new Set(failures.map((item) => item.entryId)))}
            />
          )}
        </div>
      )}
      {data.build && (
        <p>
          <PublicationBuildStatus targetVersion={data.build.targetVersion} change="unpublished" />
        </p>
      )}
    </section>
  );
}
