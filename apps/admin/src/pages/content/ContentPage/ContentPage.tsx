import type { ContentModelDto } from "@lacecms/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  EntryStatusBadge,
  isRouteLessCollection,
  useEntryOverview,
} from "../../../entities/content/index.js";
import { useSessionRecovery } from "../../../entities/session/index.js";
import {
  adminQueryKeys,
  errorDescription,
  technicalDetails,
  useAdminClient,
} from "../../../shared/api/index.js";
import { cn, formatAbsoluteTime, formatRelativeTime } from "../../../shared/lib/index.js";
import { Badge } from "../../../shared/ui/Badge/index.js";
import { EmptyState } from "../../../shared/ui/EmptyState/index.js";
import { ErrorState } from "../../../shared/ui/ErrorState/index.js";
import { pageClass } from "../../../shared/ui/layout/index.js";
import { LoadingState } from "../../../shared/ui/LoadingState/index.js";
import { Skeleton } from "../../../shared/ui/Skeleton/index.js";

const cardClass =
  "relative flex min-w-0 flex-col gap-2 rounded-lg border border-card-border bg-card px-4 py-3 wrap-anywhere text-card-foreground shadow-xs transition-colors duration-(--duration-fast) hover:bg-accent/40";
// Stretches the card title link over the whole card for a larger target.
const cardLinkClass =
  "text-card-foreground after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none focus-visible:after:outline-(length:--focus-ring-width) focus-visible:after:outline-offset-(--focus-ring-offset) focus-visible:after:outline-solid focus-visible:after:outline-ring";
const gridClass =
  "m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,max(16.5rem,40%)),1fr))] gap-3 p-0 @min-[61.75rem]/content:grid-cols-[repeat(auto-fit,minmax(16.5rem,1fr))]";
const cardTitleClass = "m-0 text-card-title font-semibold";
const cardDetailsClass = "m-0 text-meta text-muted-foreground";
const cardBadgeClass = "text-(length:--text-meta) leading-(--text-meta--line-height)";
const modelItemClass = "grid min-w-0 wrap-anywhere";

function modelLabel(model: Pick<ContentModelDto, "key" | "label">) {
  return model.label ?? model.key;
}

/** Status overview of every configured page, collection and global. */
export function ContentPage() {
  const client = useAdminClient();
  const models = useQuery({ queryFn: client.listModels, queryKey: adminQueryKeys.models });
  useSessionRecovery(models.error);
  const pages = models.data?.items.filter((model) => model.kind === "page") ?? [];
  const collections = models.data?.items.filter((model) => model.kind === "collection") ?? [];
  const globals = models.data?.items.filter((model) => model.kind === "global") ?? [];
  return (
    <section
      className={cn(pageClass, "@container/content max-w-[66.25rem] gap-5")}
      aria-labelledby="content-title"
    >
      <h1 id="content-title">Content</h1>
      {models.isPending ? <LoadingState label="Loading content models" lines={3} /> : undefined}
      {models.error === null ? undefined : (
        <ErrorState
          description={errorDescription(models.error)}
          technicalDetails={technicalDetails(models.error)}
        />
      )}
      {models.data?.items.length === 0 ? (
        <EmptyState
          description="Define a page, collection or global in lace.config.ts, restart the local API, then run pnpm content:sync. Models are defined in code."
          title="No content models configured"
        />
      ) : undefined}
      {pages.length === 0 ? undefined : (
        <section aria-labelledby="pages-title" className="grid scroll-mt-4 gap-3" id="pages">
          <h2 className="m-0" id="pages-title">
            Pages
          </h2>
          <ul className={gridClass}>
            {pages.map((model) => (
              <li className={modelItemClass} key={model.key}>
                <SingletonCard model={model} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {collections.length === 0 ? undefined : (
        <section aria-labelledby="collections-title" className="grid gap-3">
          <h2 className="m-0" id="collections-title">
            Collections
          </h2>
          <ul className={gridClass}>
            {collections.map((model) => (
              <li className={modelItemClass} key={model.key}>
                <CollectionCard model={model} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {globals.length === 0 ? undefined : (
        <section aria-labelledby="globals-title" className="grid scroll-mt-4 gap-3" id="globals">
          <h2 className="m-0" id="globals-title">
            Globals
          </h2>
          <ul className={gridClass}>
            {globals.map((model) => (
              <li className={modelItemClass} key={model.key}>
                <SingletonCard model={model} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function CardSkeleton({ label }: { readonly label: string }) {
  return (
    <div aria-label={label} className={cardClass} role="status">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-3 w-40" />
    </div>
  );
}

/** A page or global: one configuration-defined entry, opened directly. */
function SingletonCard({ model }: { readonly model: ContentModelDto }) {
  const overview = useEntryOverview(model.key);
  useSessionRecovery(overview.error);
  const label = modelLabel(model);
  if (overview.isPending) return <CardSkeleton label={`Loading ${label}`} />;
  if (overview.error !== null)
    return (
      <ErrorState
        description={errorDescription(overview.error)}
        technicalDetails={technicalDetails(overview.error)}
        title={`${label} is unavailable`}
      />
    );
  const entry = overview.data.items[0];
  const noun = model.kind === "global" ? "global" : "page";
  if (entry === undefined)
    return (
      <EmptyState
        description={`This ${noun} has no editable draft yet. Local synchronization may be pending: run pnpm content:sync, then reload.`}
        title={model.kind === "global" ? `${label} draft missing` : "Page draft missing"}
      />
    );
  return (
    <article className={cardClass}>
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <h3 className={cardTitleClass}>
            <Link
              className={cardLinkClass}
              params={{ entryId: entry.id, modelKey: model.key }}
              to="/content/$modelKey/$entryId"
            >
              {label}
            </Link>
          </h3>
          {model.path === undefined ? undefined : (
            <span className={`${cardDetailsClass} font-mono`}>{model.path}</span>
          )}
          {model.kind === "global" && model.description !== undefined ? (
            <span className={cardDetailsClass}>{model.description}</span>
          ) : undefined}
        </div>
        <EntryStatusBadge className={cardBadgeClass} status={entry.status} />
      </div>
      <p className={`${cardDetailsClass} mt-auto pt-1`}>
        Edited{" "}
        <time dateTime={entry.updatedAt} title={formatAbsoluteTime(entry.updatedAt)}>
          {formatRelativeTime(entry.updatedAt)}
        </time>{" "}
        by {entry.updatedBy.displayName}
      </p>
    </article>
  );
}

function CollectionCard({ model }: { readonly model: ContentModelDto }) {
  const overview = useEntryOverview(model.key);
  useSessionRecovery(overview.error);
  const label = modelLabel(model);
  if (overview.isPending) return <CardSkeleton label={`Loading ${label}`} />;
  if (overview.error !== null)
    return (
      <ErrorState
        description={errorDescription(overview.error)}
        technicalDetails={technicalDetails(overview.error)}
        title={`${label} is unavailable`}
      />
    );
  const { totals } = overview.data;
  return (
    <article className={cardClass}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h3 className={cardTitleClass}>
          <Link className={cardLinkClass} params={{ modelKey: model.key }} to="/content/$modelKey">
            {label}
          </Link>
        </h3>
        {totals.all > 0 && (
          <p className={`${cardDetailsClass} tabular-nums`}>
            {totals.all} {totals.all === 1 ? "entry" : "entries"}
          </p>
        )}
      </div>
      {!isRouteLessCollection(model) && (
        <p className={`${cardDetailsClass} font-mono`}>{model.route}</p>
      )}
      {totals.all === 0 ? (
        <p className={`${cardDetailsClass} mt-auto pt-1`}>No entries</p>
      ) : (
        <ul
          aria-label="Entry status counts"
          className={`${cardDetailsClass} mt-auto flex min-h-6 list-none flex-wrap items-center gap-x-2 gap-y-1 p-0 pt-1 tabular-nums`}
        >
          {totals.published > 0 && <li>{totals.published} published</li>}
          {totals.changed > 0 && (
            <li>
              <Badge
                className={`${cardBadgeClass} bg-accent text-accent-foreground`}
                variant="secondary"
              >
                {totals.changed} changed
              </Badge>
            </li>
          )}
          {totals.draft > 0 && (
            <li>
              <Badge className={cardBadgeClass} variant="warning">
                {totals.draft} {totals.draft === 1 ? "draft" : "drafts"}
              </Badge>
            </li>
          )}
        </ul>
      )}
    </article>
  );
}
