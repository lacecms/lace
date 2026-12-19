import { useEffect, useReducer } from "react";
import { serverNow } from "./schedule-time.js";

/** Recheck at the boundary, even when the next server poll is later or paused. */
export function useRemaining(sample: { now: string; receivedAt: number }, iso: string | undefined) {
  const [, tick] = useReducer((n) => n + 1, 0);
  const remaining = iso === undefined ? 0 : Date.parse(iso) - serverNow(sample);
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(tick, Math.min(60000, Math.ceil(remaining)));
    return () => clearTimeout(timer);
  }, [remaining]);
  return remaining;
}
