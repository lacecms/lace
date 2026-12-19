import type { PublicationScheduleDto } from "@lacecms/contracts";
import type { ReactNode } from "react";
import { Button } from "../../../shared/ui/Button/index.js";
import { localInstant } from "../schedule-time.js";
import { useRemaining } from "../use-remaining.js";
import { PublicationBuildStatus } from "../PublicationBuildStatus/index.js";

const reasons = {
  manual: "Cancelled by a publisher.",
  published: "Published immediately.",
  unpublished: "The entry was unpublished.",
  trashed: "The entry was moved to trash.",
  authority_lost: "The scheduler can no longer publish.",
  invalid_draft: "The saved draft failed validation.",
  route_conflict: "Another entry uses this path.",
  dependency_unavailable: "Required content or media is unavailable.",
  attempts_exhausted: "All processing attempts failed.",
};
const labels = {
  pending: "Scheduled",
  published: "Published",
  current: "Already current",
  cancelled: "Cancelled",
  failed: "Failed",
};
type Observation = PublicationScheduleDto & { receivedAt: number };
function Appointment({ sample }: { sample: Observation }) {
  const item = sample.schedule;
  const remaining = useRemaining(sample, item?.state === "pending" ? item.requestedAt : undefined);
  if (!item) return <span>No publication scheduled</span>;
  return (
    <>
      <strong>{labels[item.state]}</strong>
      <span>Scheduled by {item.scheduler.displayName}</span>
      <span>Requested for {localInstant(item.requestedAt)}</span>
      {item.state !== "pending" && <span>Completed {localInstant(item.completedAt)}</span>}
      {"revision" in item && <span>Revision {item.revision}</span>}
      {"reason" in item && <span>{reasons[item.reason]}</span>}
      {item.state === "published" && (
        <div>
          <PublicationBuildStatus scheduled change="published" targetVersion={item.targetVersion} />
        </div>
      )}
      {item.state === "pending" && remaining <= 0 && <span>Waiting for execution</span>}
    </>
  );
}

export function ScheduleStatus({
  sample,
  failed,
  retry,
  children,
}: {
  sample: Observation | undefined;
  failed: boolean;
  retry: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-2 border-t border-border pt-3 wrap-anywhere">
      <div aria-live="polite" className="grid gap-1">
        {failed && (
          <span className="text-destructive">
            {sample ? "Schedule may be out of date." : "Schedule unavailable."}
          </span>
        )}
        {sample ? <Appointment sample={sample} /> : !failed && "Checking schedule…"}
      </div>
      {failed ? (
        <Button className="justify-self-start" variant="outline" size="sm" onClick={retry}>
          Retry schedule read
        </Button>
      ) : null}
      {children}
    </div>
  );
}
