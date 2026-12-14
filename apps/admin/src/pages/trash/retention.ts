const hour = 3_600_000;
const day = 24 * hour;

export function retention(purgeAt: string | null, now: number) {
  if (purgeAt === null) return { label: "No deadline", urgent: false };
  const remaining = Date.parse(purgeAt) - now;
  if (remaining <= 0) return { label: "Due for cleanup", urgent: true };
  if (remaining < hour) return { label: "Less than an hour left", urgent: true };
  // Switch to hours below the threshold so 71 hours never reads as three days.
  if (remaining < 3 * day) {
    const hours = Math.floor(remaining / hour);
    return { label: `${hours} ${hours === 1 ? "hour" : "hours"} left`, urgent: true };
  }
  return { label: `${Math.floor(remaining / day)} days left`, urgent: false };
}
