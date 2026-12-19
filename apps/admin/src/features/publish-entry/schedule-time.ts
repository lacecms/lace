export function viewingZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function two(value: number) {
  return String(value).padStart(2, "0");
}

function offsetLabel(minutes: number) {
  const absolute = Math.abs(minutes);
  return `UTC${minutes < 0 ? "−" : "+"}${two(Math.floor(absolute / 60))}:${two(absolute % 60)}`;
}

function calendar(instant: Date, zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(instant.getUTCSeconds() || instant.getUTCMilliseconds() ? { second: "2-digit" } : {}),
    ...(instant.getUTCMilliseconds() ? { fractionalSecondDigits: 3 } : {}),
  }).format(instant);
}

export function localInstant(iso: string) {
  const instant = new Date(iso);
  const zone = viewingZone();
  return `${calendar(instant, zone)} · ${zone} (${offsetLabel(-instant.getTimezoneOffset())})`;
}

export function resolveMinute(date: string, time: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date.startsWith("0000") ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  )
    return undefined;
  const nominal = new Date(`${date}T${time}:00.000Z`);
  if (!Number.isFinite(nominal.getTime()) || !nominal.toISOString().startsWith(date))
    return undefined;
  const matches = [];
  // Try each plausible offset, earliest instant first. A local Date constructor
  // would normalize skipped minutes and silently choose one side of a fold.
  for (let offset = 840; offset >= -840; offset--) {
    const instant = new Date(nominal.getTime() - offset * 60000);
    if (
      -instant.getTimezoneOffset() === offset &&
      instant.getFullYear() === nominal.getUTCFullYear() &&
      instant.getMonth() === nominal.getUTCMonth() &&
      instant.getDate() === nominal.getUTCDate() &&
      instant.getHours() === nominal.getUTCHours() &&
      instant.getMinutes() === nominal.getUTCMinutes() &&
      instant.getSeconds() === 0 &&
      instant.getUTCFullYear() <= 9999
    ) {
      matches.push({
        iso: instant.toISOString(),
        offset: offsetLabel(offset),
        utc: calendar(instant, "UTC") + " UTC",
      });
    }
  }
  return matches;
}

export function serverNow(sample: { now: string; receivedAt: number }) {
  return Date.parse(sample.now) + performance.now() - sample.receivedAt;
}
