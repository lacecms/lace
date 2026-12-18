import { isPublicationSchedule, type PublicationSchedule } from "@lacecms/application";
import { failure } from "../shared/failures.js";
export function scheduleValue(row: Record<string, unknown>): PublicationSchedule {
  const value = {
    entryId: row.entry_id,
    scheduleId: row.schedule_id,
    version: row.version,
    schedulerId: row.scheduler_id,
    requestedAt: row.requested_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    command: {
      operation: row.operation,
      actorId: row.actor_id,
      requestKey: row.request_key,
      inputDigest: row.input_digest,
    },
    state: row.state,
    processAt: row.process_at,
    notifyAt: row.notify_at,
    attempts: row.attempts,
    leaseGeneration: row.lease_generation,
    leaseUntil: row.lease_until,
    completedAt: row.completed_at,
    revision: row.revision,
    targetVersion: row.target_version,
    reason: row.reason,
  };
  if (!isPublicationSchedule(value)) failure("Invalid stored publication schedule.");
  return value;
}
