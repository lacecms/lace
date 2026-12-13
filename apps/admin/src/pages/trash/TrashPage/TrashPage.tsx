import {
  fitsListQueryLimits,
  NODE_LIST_QUERY_LIMITS,
  type TrashListPageDto,
} from "@lacecms/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { AlertTriangle, Search, ShieldOff, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PurgeEntryDialog, useTrashFeedback } from "../../../features/delete-entry/index.js";
import { useCan, useSession, useSessionRecovery } from "../../../entities/session/index.js";
import {
  adminQueryKeys,
  errorDescription,
  technicalDetails,
  useAdminClient,
  useCursorList,
} from "../../../shared/api/index.js";
import { formatAbsoluteTime } from "../../../shared/lib/index.js";
import { Button } from "../../../shared/ui/Button/index.js";
import { CursorListActions } from "../../../shared/ui/CursorListActions/index.js";
import { EmptyState } from "../../../shared/ui/EmptyState/index.js";
import { ErrorState } from "../../../shared/ui/ErrorState/index.js";
import { Input } from "../../../shared/ui/Input/index.js";
import { pageClass } from "../../../shared/ui/layout/index.js";
import { LoadingState } from "../../../shared/ui/LoadingState/index.js";
import { NativeSelect } from "../../../shared/ui/NativeSelect/index.js";
import { PageDeadEnd } from "../../../shared/ui/PageState/index.js";
import { MAX_PUBLICATION_SELECTION } from "@lacecms/content";
import { TrashResults, TrashSelectionDialog } from "../../../widgets/collection-entries/index.js";
import { retention } from "../retention.js";

const route = getRouteApi("/_protected/trash");

export function TrashPage() {
  const { permitted, session } = route.useRouteContext();
  return permitted ? (
    <TrashList key={session.id} />
  ) : (
    <PageDeadEnd
      title="Access denied"
      icon={ShieldOff}
      description="You need content writing permission to view Trash."
    />
  );
}

function TrashList() {
  const { id } = useSession();
  const client = useAdminClient();
  const cache = useQueryClient();
  const { q, modelKey } = route.useSearch();
  const navigate = route.useNavigate();
  const models = useQuery({ queryKey: adminQueryKeys.models, queryFn: client.listModels });
  useSessionRecovery(models.error);
  const list = useCursorList(
    adminQueryKeys.trashList(id, q, modelKey),
    (cursor) => client.listTrash({ q, modelKey, cursor }),
    // Returning to a previous filter must also restart at the newest deletion.
    { gcTime: 0 },
  );
  const { query } = list;
  useSessionRecovery(query.error);
  const latest = query.data?.pages.at(-1);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  useEffect(() => {
    if (!latest) return;
    const queryKey = adminQueryKeys.trashCount(id);
    // A slower sidebar request from the previous route must not replace this total.
    void cache.cancelQueries({ queryKey, exact: true });
    cache.setQueryData(queryKey, latest.total);
  }, [cache, id, latest]);

  const collections = new Map<string, string>();
  for (const model of models.data?.items ?? []) {
    if (model.kind === "collection") collections.set(model.key, model.label ?? model.key);
  }
  // Persisted models can still own retained drafts after a configuration change.
  for (const item of items) collections.set(item.modelKey, item.modelLabel);
  if (modelKey && !collections.has(modelKey)) collections.set(modelKey, modelKey);

  const search = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(q ?? "");
  const limits = models.data?.listQueryLimits ?? NODE_LIST_QUERY_LIMITS;
  const invalid = !fitsListQueryLimits(draft.trim(), limits);
  const term = draft.trim() || undefined;
  useEffect(() => {
    setDraft((current) => (current.trim() === (q ?? "") ? current : (q ?? "")));
  }, [q]);
  useEffect(() => {
    if (term === q || invalid) return;
    const timer = setTimeout(() => {
      void navigate({ search: { q: term, modelKey }, replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [term, q, invalid, modelKey, navigate]);

  const filtered = Boolean(q || modelKey);
  function clear() {
    setDraft("");
    void navigate({ search: {}, replace: true });
    search.current?.focus();
  }

  return (
    <section className={pageClass} aria-labelledby="trash-title">
      <header className="grid gap-1">
        <h1 id="trash-title" tabIndex={-1}>
          Trash
        </h1>
        <p className="m-0 text-muted-foreground">
          Restore the last saved draft of an entry. It stays unpublished until you publish it again.
        </p>
      </header>
      <div className="grid min-w-0 items-center gap-2 sm:grid-cols-[minmax(0,22rem)_minmax(0,15rem)_auto]">
        <div className="relative min-w-0">
          <Search
            aria-hidden="true"
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={search}
            className="h-9 pl-9"
            type="search"
            aria-label="Search Trash by title"
            placeholder="Search by title"
            maxLength={limits.maxSearchLength}
            value={draft}
            aria-invalid={invalid}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        </div>
        <NativeSelect
          aria-label="Filter by collection"
          value={modelKey ?? ""}
          onChange={(event) =>
            void navigate({
              search: { q: invalid ? q : term, modelKey: event.currentTarget.value || undefined },
            })
          }
        >
          <option value="">All collections</option>
          {[...collections].map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </NativeSelect>
        {filtered || draft ? (
          <Button className="justify-self-start" variant="ghost" onClick={clear}>
            Clear filters
          </Button>
        ) : null}
        {invalid ? (
          <span className="text-sm text-destructive sm:col-span-full" role="alert">
            Search is too long. Shorten it to update the results.
          </span>
        ) : null}
      </div>
      <TrashResults />
      {models.error ? (
        <ErrorState
          title="Could not load collections"
          description={errorDescription(models.error)}
          technicalDetails={technicalDetails(models.error)}
          onRetry={() => void models.refetch()}
        />
      ) : null}
      {query.isPending ? <LoadingState label="Loading Trash" lines={4} /> : null}
      {latest?.cleanup === "paused" ? (
        <div className="rounded-md border bg-muted p-3 text-sm" role="status">
          <strong>Automatic cleanup is paused.</strong> Saved deadlines still apply when cleanup
          resumes. Entries without a deadline stay until manually deleted.
        </div>
      ) : null}
      {latest && items.length === 0 && !query.error ? (
        <div role="status">
          <EmptyState
            icon={Trash2}
            title={filtered ? "No matching entries" : "Trash is empty"}
            description={
              filtered
                ? "Try a different title or clear the filters to see all entries."
                : "Entries moved to Trash from any collection will appear here."
            }
          />
        </div>
      ) : null}
      {latest && latest.total > 0 ? (
        <div className="grid min-w-0 gap-2">
          <div className="text-sm text-muted-foreground" role="status">
            {filtered
              ? `${items.length} shown · ${latest.total} in Trash`
              : `Showing ${items.length} of ${latest.total} in Trash`}
          </div>
          <TrashRows
            key={JSON.stringify([q, modelKey])}
            total={latest.total}
            items={items}
            serverTime={latest.now}
            receivedAt={query.dataUpdatedAt}
          />
        </div>
      ) : null}
      <CursorListActions list={list} label="Load more" errorTitle="Could not load Trash" />
    </section>
  );
}

function TrashRows({
  total,
  items,
  serverTime,
  receivedAt,
}: {
  readonly total: number;
  readonly items: TrashListPageDto["items"];
  readonly serverTime: string;
  readonly receivedAt: number;
}) {
  const { restore } = useTrashFeedback();
  const canPurge = useCan("content:purge");
  const focusHeading = () => document.getElementById("trash-title")?.focus();
  const [selection, setSelection] = useState(new Map<string, number>());
  const selected = items.filter((item) => selection.get(item.entryId) === item.revision);
  const rows = selected.map(({ entryId, title, revision, modelKey, modelLabel }) => ({
    entryId,
    title,
    expectedRevision: revision,
    modelKey,
    modelLabel,
  }));
  function accepted() {
    setSelection(new Map());
  }
  const [tick, setTick] = useState(receivedAt);
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const now = Date.parse(serverTime) + Math.max(0, tick - receivedAt);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {items.length > 0 && (
          <>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                ref={(input) => {
                  if (input) input.indeterminate = rows.length > 0 && rows.length < items.length;
                }}
                checked={rows.length === items.length}
                onChange={(event) =>
                  setSelection(
                    event.currentTarget.checked
                      ? new Map(items.map((item) => [item.entryId, item.revision]))
                      : new Map(),
                  )
                }
              />
              Select all loaded entries
            </label>
            <span role="status">
              {rows.length} selected · Limit {MAX_PUBLICATION_SELECTION}
            </span>
            <TrashSelectionDialog action="restore" rows={rows} onAccepted={accepted} />
            <TrashSelectionDialog action="purge" rows={rows} onAccepted={accepted} />
          </>
        )}
        <TrashSelectionDialog action="empty" total={total} onAccepted={accepted} />
      </div>
      {items.length > 0 && (
        <ul
          className="m-0 list-none divide-y rounded-lg border bg-card p-0 text-sm"
          aria-label="Entries in Trash"
        >
          {items.map((item) => {
            const { label, urgent } = retention(item.purgeAt, now);
            return (
              <li
                key={item.entryId}
                className="grid min-w-0 items-center gap-3 p-4 wrap-anywhere sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1"
                    aria-label={`Select ${item.title}`}
                    checked={selection.get(item.entryId) === item.revision}
                    onChange={(event) => {
                      const next = new Map(selection);
                      if (event.currentTarget.checked) next.set(item.entryId, item.revision);
                      else next.delete(item.entryId);
                      setSelection(next);
                    }}
                  />
                  <div className="grid gap-1">
                    <strong className="font-semibold">{item.title}</strong>
                    <span className="text-muted-foreground">{item.modelLabel}</span>
                  </div>
                </div>
                <div className="grid gap-1">
                  <span>Moved by {item.deletedBy.displayName}</span>
                  <time className="text-muted-foreground" dateTime={item.deletedAt}>
                    {formatAbsoluteTime(item.deletedAt)}
                  </time>
                </div>
                <div className="grid gap-1">
                  {urgent ? (
                    <strong className="flex items-center gap-1 text-destructive">
                      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                      {label}
                    </strong>
                  ) : (
                    <span>{label}</span>
                  )}
                  {item.purgeAt ? (
                    <time className="text-muted-foreground" dateTime={item.purgeAt}>
                      <span className="sr-only">Cleanup deadline </span>
                      {formatAbsoluteTime(item.purgeAt)}
                    </time>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end lg:flex-col lg:items-stretch xl:flex-row">
                  <Button
                    variant="outline"
                    aria-label={`Restore “${item.title}”`}
                    disabled={restore.isPending}
                    onClick={() =>
                      restore.mutate(
                        { entryId: item.entryId, revision: item.revision },
                        {
                          onSuccess: (result) => {
                            if (result) focusHeading();
                          },
                        },
                      )
                    }
                  >
                    {restore.isPending && restore.variables.entryId === item.entryId
                      ? "Restoring…"
                      : "Restore"}
                  </Button>
                  {canPurge ? (
                    <PurgeEntryDialog
                      key={item.revision}
                      item={item}
                      disabled={restore.isPending}
                      onRemoved={focusHeading}
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
