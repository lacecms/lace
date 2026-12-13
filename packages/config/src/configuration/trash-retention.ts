import { isPlainObject } from "@lacecms/content";
import type { TrashRetentionPolicy } from "../models/types.js";
import { fail } from "../shared/errors.js";

export const TRASH_RETENTION_DAY_MS = 86_400_000;
// Lace REST timestamps use a four-digit UTC year.
const lastUtcTimestamp = Date.parse("9999-12-31T23:59:59.999Z");

/** Normalizes the portable policy. Composition also checks it against its startup clock. */
export function normalizeTrashRetentionPolicy(input: unknown, now = 0): TrashRetentionPolicy {
  if (
    input !== undefined &&
    (input === null || typeof input !== "object" || !isPlainObject(input))
  ) {
    fail("config.trash must be a plain object.");
  }

  const configured = input?.retentionDays;
  const retentionDays = configured === undefined ? 30 : configured;
  if (
    retentionDays !== null &&
    (typeof retentionDays !== "number" ||
      !Number.isSafeInteger(retentionDays) ||
      retentionDays < 1 ||
      retentionDays > Math.floor((lastUtcTimestamp - now) / TRASH_RETENTION_DAY_MS))
  ) {
    fail(
      "config.trash.retentionDays must be a positive whole number of days within the supported UTC deadline range or null.",
    );
  }
  return Object.freeze({ retentionDays });
}
