import type { PublicationGroupPageDto } from "@lacecms/contracts";
import { useQuery } from "@tanstack/react-query";
import { adminQueryKeys, useAdminClient } from "../../../shared/api/index.js";
import { useSessionRecovery } from "../../../entities/session/index.js";
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { PublicationBuildStatus } from "../../../features/publish-entry/index.js";
import { Badge } from "../../../shared/ui/Badge/index.js";
import { Button } from "../../../shared/ui/Button/index.js";
import { publicationIssue, resultLabel, type PublicationItem } from "../publication-results.js";
import type { PublicationSelectionControls } from "../publication-selection.js";

const outcomes = {
  published: { label: "Published", variant: "success" },
  current: { label: "Already current", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
  pending: { label: "Pending", variant: "warning" },
} as const satisfies Record<PublicationItem["state"], { label: string; variant: string }>;

function Prerequisite({ entryId }: { entryId: string }) {
  const client = useAdminClient();
  const entry = useQuery({
    queryKey: adminQueryKeys.entry(entryId),
    queryFn: () => client.loadEntry(entryId),
  });
  useSessionRecovery(entry.error);
  if (!entry.data) return <span>Review the referenced entry in the affected field.</span>;
  return (
    <Link
      className="underline"
      params={{ modelKey: entry.data.model.key, entryId }}
      to="/content/$modelKey/$entryId"
    >
      Review prerequisite: {entry.data.draft.title}
    </Link>
  );
}

export function PublicationResults({
  result,
  modelKey,
  selection,
  dismiss,
}: {
  result: PublicationGroupPageDto;
  modelKey: string;
  selection?: PublicationSelectionControls | undefined;
  dismiss(): void;
}) {
  const { published, current, failed, pending } = result.counts;
  const processed = published + current + failed;
  const total = processed + pending;
  return (
    <section aria-label="Publication results" className="grid gap-2 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-2">
        <h2 className="m-0">
          {result.closedAt ? "Publication complete" : "Publication in progress"}
        </h2>
        {result.closedAt && (
          <Button aria-label="Dismiss results" size="icon" variant="ghost" onClick={dismiss}>
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      <p role="status">
        {published} published · {current} already current · {failed} failed · {pending} pending
      </p>
      {!result.closedAt && (
        <div
          aria-label="Publication progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={processed}
          aria-valuetext={`${processed} of ${total} entries processed`}
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
        >
          <div
            className="h-full bg-primary transition-[width] duration-(--duration-normal) ease-standard motion-reduce:transition-none"
            style={{ width: `${total ? (processed / total) * 100 : 0}%` }}
          />
        </div>
      )}
      <ol aria-label="Entry results" className="grid gap-2">
        {result.items.map((row) => (
          <li key={row.entryId}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                <strong>{resultLabel(row)}</strong> · Revision {row.revision}
              </span>
              <Badge variant={outcomes[row.state].variant}>{outcomes[row.state].label}</Badge>
            </div>
            {row.state === "failed" && (
              <div className="grid justify-items-start gap-1">
                <span>
                  {publicationIssue(row)} {row.fieldPath && <code>{row.fieldPath}</code>}
                </span>
                {row.blocker && <Prerequisite entryId={row.blocker} />}
                {row.reason !== "ENTRY_MISSING" && row.reason !== "COLLECTION_CHANGED" && (
                  <Link
                    className="underline"
                    params={{ modelKey, entryId: row.entryId }}
                    to="/content/$modelKey/$entryId"
                  >
                    Edit {resultLabel(row)}
                  </Link>
                )}
                {selection && (
                  <label>
                    <input
                      type="checkbox"
                      checked={selection.ids.has(row.entryId)}
                      disabled={selection.disabled}
                      onChange={(event) =>
                        selection.toggle([row.entryId], event.currentTarget.checked)
                      }
                    />{" "}
                    Include {resultLabel(row)} in review
                  </label>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      {result.receipt ? (
        <p>
          <PublicationBuildStatus targetVersion={result.receipt.targetVersion} change="published" />
        </p>
      ) : (
        result.closedAt && <p>No build requested.</p>
      )}
    </section>
  );
}
