import type { BackupFailureReason, BackupRunDto } from "@lacecms/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useSessionRecovery } from "../../entities/session/index.js";
import {
  AdminClientError,
  adminQueryKeys,
  errorDescription,
  useAdminClient,
} from "../../shared/api/index.js";
import { formatAbsoluteTime } from "../../shared/lib/index.js";
import { Button } from "../../shared/ui/Button/index.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../shared/ui/Dialog/index.js";
import { cardClass } from "../../shared/ui/layout/index.js";

const labels: Record<BackupRunDto["phase"], string> = {
  queued: "Queued",
  preparing: "Pausing writes",
  capturing: "Creating backup",
  resuming: "Resuming CMS",
  succeeded: "Completed",
  failed: "Failed",
};
const reasonText: Record<BackupFailureReason, string> = {
  preflight_failed: "The runner could not verify configuration. Check the runner setup.",
  writer_drain_failed:
    "Writes could not be confirmed idle. Check the maintenance status before retrying.",
  capture_failed: "Backup capture failed. Check the runner logs and private archive storage.",
  interrupted: "The backup was interrupted. Check the runner’s recovery status.",
  service_resume_failed: "The runner could not confirm that CMS service resumed.",
};

interface Attempt {
  readonly expectedLatestRunId: string | null;
  readonly idempotencyKey: string;
  readonly observedAt: number;
  readonly runId?: string;
}

function active(run: BackupRunDto | null | undefined): boolean {
  return run != null && run.phase !== "succeeded" && run.phase !== "failed";
}

export function BackupsSection() {
  const client = useAdminClient();
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const submitting = useRef(false);
  const status = useQuery({
    queryKey: adminQueryKeys.backupStatus,
    queryFn: client.loadBackupStatus,
    refetchInterval: (query) => {
      if (query.state.error instanceof AdminClientError && query.state.error.status === 401)
        return false;
      const latest = query.state.data?.latestRun;
      const stillWaiting = attempt !== null && (latest?.id ?? null) === attempt.expectedLatestRunId;
      return active(latest) || stillWaiting ? 3_000 : false;
    },
  });
  const start = useMutation({
    mutationFn: (input: Attempt) => client.createBackup(input),
    retry: false,
    onSuccess: (receipt, submitted) => setAttempt({ ...submitted, runId: receipt.runId }),
    onError: (error) => {
      if (error instanceof AdminClientError && error.status !== undefined && error.status < 500)
        setAttempt(null);
    },
    onSettled: () => {
      submitting.current = false;
      void status.refetch();
    },
  });
  useSessionRecovery(status.error ?? start.error);
  const latest = status.data?.latestRun;
  const waiting = attempt !== null && (latest?.id ?? null) === attempt.expectedLatestRunId;
  const fresh = status.error === null && status.data?.canStart === true;
  const canRetry =
    waiting && attempt.runId === undefined && status.dataUpdatedAt > attempt.observedAt && fresh;
  const canStart = fresh && !waiting && !start.isPending;
  function submit(replay?: Attempt) {
    if (submitting.current || !fresh) return;
    submitting.current = true;
    const next = replay ?? {
      expectedLatestRunId: latest?.id ?? null,
      idempotencyKey: crypto.randomUUID(),
      observedAt: status.dataUpdatedAt,
    };
    setAttempt(next);
    setOpen(false);
    start.mutate(next);
  }
  return (
    <section aria-labelledby="settings-backups-title" className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="settings-backups-title" className="m-0 text-lg font-semibold">
          Backups
        </h2>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" disabled={!canStart}>
              Create backup
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create backup?</DialogTitle>
              <DialogDescription>
                The CMS and media served through its API may be temporarily unavailable while the
                database and originals are captured.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button disabled={!canStart} onClick={() => submit()}>
                Start backup
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <div aria-live="polite" className="grid gap-1 text-sm">
        {status.isPending && <p className="m-0">Loading backup status…</p>}
        {status.error && (
          <p className="m-0">
            Backup status is temporarily unavailable.
            {status.data && " Showing last confirmed status."}
          </p>
        )}
        {status.data?.availability === "disabled" && (
          <p className="m-0">An operator can enable backups by configuring the backup runner.</p>
        )}
        {status.data?.availability === "unavailable" && (
          <p className="m-0">Backup runner unavailable. Check that the runner is ready.</p>
        )}
        {status.data?.availability === "ready" && !latest && !waiting && (
          <p className="m-0">No backup runs yet.</p>
        )}
        {waiting && (
          <p className="m-0">
            {attempt.runId
              ? "Backup accepted. Waiting for its status."
              : "Checking whether the backup request was accepted…"}
          </p>
        )}
        {latest && (
          <>
            <p className="m-0 font-medium">Latest backup · {labels[latest.phase]}</p>
            <BackupTime label="Requested" date={latest.acceptedAt} />
            {"startedAt" in latest && <BackupTime label="Started" date={latest.startedAt} />}
            {"capturedAt" in latest && latest.capturedAt && (
              <BackupTime label="Archive verified" date={latest.capturedAt} />
            )}
            {"finishedAt" in latest && <BackupTime label="Finished" date={latest.finishedAt} />}
            {"reason" in latest && latest.reason && (
              <p className="m-0">{reasonText[latest.reason]}</p>
            )}
            {latest.phase === "failed" && latest.recoveryRequired && (
              <p className="m-0">Operator action is required to confirm service recovery.</p>
            )}
          </>
        )}
        {start.error && !waiting && <p className="m-0">{errorDescription(start.error)}</p>}
      </div>
      {(status.error || status.data?.availability === "unavailable" || canRetry) && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={status.isFetching}
            onClick={() => void status.refetch()}
          >
            Refresh backup status
          </Button>
          {canRetry && (
            <Button
              variant="outline"
              size="sm"
              disabled={start.isPending}
              onClick={() => submit(attempt)}
            >
              Retry backup request
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function BackupTime({ label, date }: { label: string; date: string }) {
  return (
    <p className="m-0 text-muted-foreground">
      {label} <time dateTime={date}>{formatAbsoluteTime(date)}</time>
    </p>
  );
}
