import type { PublicationSchedulePageDto } from "@lacecms/contracts";
import { Link, getRouteApi } from "@tanstack/react-router";
import { ShieldOff } from "lucide-react";
import {
  scheduleLabels,
  scheduleReasons,
  localInstant,
  useRemaining,
} from "../../../features/publish-entry/index.js";
import { Badge } from "../../../shared/ui/Badge/index.js";
import { AdminClientError, technicalDetails } from "../../../shared/api/index.js";
import { EmptyState } from "../../../shared/ui/EmptyState/index.js";
import { ErrorState } from "../../../shared/ui/ErrorState/index.js";
import { LoadingState } from "../../../shared/ui/LoadingState/index.js";
import { Button, buttonVariants } from "../../../shared/ui/Button/index.js";
import { PageDeadEnd } from "../../../shared/ui/PageState/index.js";
import { pageClass, pageHeadingClass } from "../../../shared/ui/layout/index.js";
import { ChangedBoundary, useSchedules } from "../use-schedules.js";

const route = getRouteApi("/_protected/schedule");

export function SchedulePage() {
  const { permitted, session } = route.useRouteContext();
  return permitted ? <Schedule key={session.id} /> : <Denied />;
}

function Denied() {
  return (
    <PageDeadEnd
      title="Access denied"
      icon={ShieldOff}
      description="You need content reading permission to view Schedule."
    />
  );
}

function Schedule() {
  const { view } = route.useSearch();
  const { query, loadMore } = useSchedules(view);
  const { data, error } = query;
  if (data === null) return <Denied />;
  if (error instanceof AdminClientError && error.status === 401) return null;
  const restart =
    error instanceof ChangedBoundary ||
    (error instanceof AdminClientError &&
      error.status === 422 &&
      error.issues?.some((issue) => issue.path === "/after"));
  return (
    <div className={pageClass}>
      <div className={pageHeadingClass}>
        <h1>Schedule</h1>
        <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>
          Refresh
        </Button>
      </div>
      <nav aria-label="Schedule views" className="flex w-fit gap-1 rounded-lg bg-muted p-1">
        {(["pending", "results"] as const).map((value) => (
          <Link
            key={value}
            to="/schedule"
            search={{ view: value }}
            aria-current={view === value ? "page" : undefined}
            className={buttonVariants({ variant: view === value ? "outline" : "ghost" })}
          >
            {value === "pending" ? "Scheduled" : "Results"}
          </Link>
        ))}
      </nav>
      {view === "results" && (
        <p>
          Each entry shows its latest result. Published means the CMS saved a new public version.
          Open the entry to check site delivery.
        </p>
      )}
      {query.isPending && <LoadingState label="Loading schedule" />}
      {error &&
        (restart ? (
          <div role="alert" className="grid justify-items-start gap-2">
            <span>The list changed. These rows may be out of date.</span>
            <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Restart list
            </Button>
          </div>
        ) : (
          <ErrorState
            title={data ? "Schedule may be out of date" : "Schedule unavailable"}
            description="Could not load the schedule. Try refreshing from the first page."
            technicalDetails={technicalDetails(error)}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ))}
      {!error &&
        data?.items.length === 0 &&
        (view === "pending" ? (
          <EmptyState
            title="No scheduled publications"
            description="Upcoming publications will appear here when a publisher schedules an entry."
          />
        ) : (
          <EmptyState
            title="No results yet"
            description="Completed or cancelled appointments will appear here."
          />
        ))}
      {data && data.items.length > 0 && (
        <ul
          aria-label="Publication schedule"
          className="m-0 grid min-w-0 list-none divide-y divide-border rounded-lg border border-border bg-card p-0 text-card-foreground"
        >
          {data.items.map((item) => (
            <Row key={item.entryId} item={item} sample={data} />
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        {!error && data?.nextCursor && (
          <Button variant="outline" disabled={query.isFetching} onClick={loadMore}>
            Load more
          </Button>
        )}
        <span role="status" className="text-sm text-muted-foreground">
          {query.isFetching && !query.isPending
            ? "Loading…"
            : data
              ? `${data.items.length} shown`
              : ""}
        </span>
      </div>
    </div>
  );
}

function Row({
  item,
  sample,
}: {
  item: PublicationSchedulePageDto["items"][number];
  sample: { now: string; receivedAt: number };
}) {
  const { schedule } = item;
  const remaining = useRemaining(
    sample,
    schedule.state === "pending" ? schedule.requestedAt : undefined,
  );
  const waiting = schedule.state === "pending" && remaining <= 0;
  return (
    <li className="grid min-w-0 items-start gap-3 p-4 wrap-anywhere md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="grid gap-1">
        <span className="text-xs text-muted-foreground">{item.modelLabel}</span>
        <Link
          className="w-fit rounded-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:underline"
          to="/content/$modelKey/$entryId"
          params={{ modelKey: item.modelKey, entryId: item.entryId }}
        >
          {item.title}
        </Link>
      </div>
      <div className="grid gap-1">
        <span>Requested for {localInstant(schedule.requestedAt)}</span>
        {schedule.state !== "pending" && (
          <span>Completed {localInstant(schedule.completedAt)}</span>
        )}
        <span className="text-muted-foreground">Scheduled by {schedule.scheduler.displayName}</span>
      </div>
      <div className="grid gap-1">
        <Badge
          variant={
            waiting
              ? "warning"
              : schedule.state === "failed"
                ? "destructive"
                : schedule.state === "published"
                  ? "success"
                  : "secondary"
          }
        >
          {waiting ? "Waiting for execution" : scheduleLabels[schedule.state]}
        </Badge>
        {"revision" in schedule && <span>Revision {schedule.revision}</span>}
        {schedule.state === "published" && <span>Target version {schedule.targetVersion}</span>}
        {"reason" in schedule && <span>{scheduleReasons[schedule.reason]}</span>}
      </div>
    </li>
  );
}
