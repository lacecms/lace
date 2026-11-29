import { siteBuildEvent } from "../ports/outbox.js";
import { PublicationPrerequisiteError } from "./publication-prerequisite.js";
import { ContentValidationError } from "@lacecms/content";
import { actorId, contentEntryId, DomainError } from "@lacecms/domain";
import type {
  PublicationGroupPort,
  PublicationGroupLease,
  PublicationSelection,
  PublicationDiagnostic,
} from "../ports/publication-groups.js";
import type { ContentUseCases } from "./use-cases.js";

function diagnosticFor(error: unknown): PublicationDiagnostic | null {
  if (error instanceof ContentValidationError) {
    const issue = error.issues[0];
    if (!issue) return { reason: error.code };
    const blocker =
      error instanceof PublicationPrerequisiteError
        ? error.blocker
        : issue.details?.publishFirst?.entryId;
    const path =
      "/" +
      issue.path
        .map((segment) => String(segment).replaceAll("~", "~0").replaceAll("/", "~1"))
        .join("/");
    return {
      reason: /^[a-zA-Z0-9_]{1,96}$/u.test(issue.code) ? issue.code : error.code,
      ...(path.length <= 4096 && !/[\p{Cc}]/u.test(path) ? { fieldPath: path } : {}),
      ...(blocker ? { blocker } : {}),
    };
  }
  if (error instanceof DomainError) return { reason: error.code };
  return null;
}

/** Advance one confirmed row. Every write checks the lease again after asynchronous validation. */
export async function processPublicationMember(
  groups: PublicationGroupPort,
  lease: PublicationGroupLease,
  member: PublicationSelection,
  content: Pick<ContentUseCases, "preparePublication">,
  now: () => number,
) {
  try {
    const state = await groups.settle(lease, member, now());
    if (state !== "pending") return state;
    const prepared = await content.preparePublication({
      actor: { id: actorId(lease.actorId), role: "admin" },
      entryId: contentEntryId(member.entryId),
      expectedRevision: member.revision,
    });
    if (await groups.publish(lease, prepared, now())) return "published";
  } catch (error) {
    const diagnostic = diagnosticFor(error);
    if (!diagnostic) {
      if (!isTransientStorageFailure(error)) throw error;
      // An exception can follow a successful commit. Read the durable row before counting a retry.
      const observed = await groups.settle(lease, member, now());
      if (observed !== "pending") return observed;
      return groups.retry(lease, member, now());
    }
    return groups.settle(lease, member, now(), diagnostic);
  }
  return groups.settle(lease, member, now());
}

function isTransientStorageFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = "code" in error ? error.code : undefined;
  return (
    code === "SQLITE_BUSY" ||
    code === "SQLITE_LOCKED" ||
    code === "STORAGE_UNAVAILABLE" ||
    /^D1_ERROR:.*(?:overloaded|reset|temporarily unavailable)/iu.test(error.message)
  );
}

/** A runtime holding a write permit advances one row or closes an exhausted group. */
export async function advancePublicationGroup(
  groups: PublicationGroupPort,
  lease: PublicationGroupLease,
  content: Pick<ContentUseCases, "preparePublication">,
  now: () => number,
) {
  const member = await groups.next(lease, now());
  if (member) {
    await processPublicationMember(groups, lease, member, content, now);
    await groups.release(lease, now());
    return false;
  }
  const at = now();
  return groups.close(
    lease,
    siteBuildEvent({
      reason: "publication",
      requestedBy: lease.actorId,
      requestedAt: at,
      publishedSnapshotId: null,
    }),
    at,
  );
}
