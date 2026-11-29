import type { PublicationGroupPageDto } from "@lacecms/contracts";
import { useQuery } from "@tanstack/react-query";
import { adminQueryKeys, useAdminClient } from "../../../shared/api/index.js";
import { useSessionRecovery } from "../../../entities/session/index.js";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { PublicationBuildStatus } from "../../../features/publish-entry/index.js";
import { Button } from "../../../shared/ui/Button/index.js";
import { publicationIssue, resultLabel, resultPageSize } from "../publication-results.js";
import type { PublicationSelectionControls } from "../publication-selection.js";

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
  const [limit, setLimit] = useState(resultPageSize);
  const { published, current, failed, pending } = result.counts;
  return (
    <section aria-label="Publication results" className="grid gap-2 rounded-lg border p-4">
      <h2>{result.closedAt ? "Publication complete" : "Publication in progress"}</h2>
      <p role="status">
        {published} published · {current} already current · {failed} failed · {pending} pending
      </p>
      <ol aria-label="Entry results" className="grid max-h-72 gap-2 overflow-y-auto">
        {result.items.slice(0, limit).map((row) => (
          <li key={row.entryId}>
            <strong>{resultLabel(row)}</strong> · Revision {row.revision} ·{" "}
            {row.state === "current" ? "already current" : row.state}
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
      {result.items.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + resultPageSize)}>
          Show more results
        </Button>
      )}
      {result.receipt ? (
        <p>
          <PublicationBuildStatus targetVersion={result.receipt.targetVersion} change="published" />
        </p>
      ) : (
        result.closedAt && <p>No build requested.</p>
      )}
      {result.closedAt && (
        <Button className="justify-self-start" variant="ghost" onClick={dismiss}>
          Dismiss results
        </Button>
      )}
    </section>
  );
}
