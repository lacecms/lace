import { useSyncExternalStore } from "react";
import * as v from "valibot";

// Only opaque handles survive a reload. The server checks ownership on every read.
const checkpoints = v.array(
  v.strictObject({
    key: v.pipe(v.string(), v.uuid()),
    groupId: v.optional(v.pipe(v.string(), v.minLength(1))),
  }),
);
type Checkpoint = v.InferOutput<typeof checkpoints>[number];
const fallback = new Map<string, string>();
const submitting = new Set<string>();
const event = "lace-trash-groups";
const storageKey = (actor: string) => "lace.trash." + actor;

function snapshot(actor: string) {
  const local = fallback.get(actor);
  if (local !== undefined) return local;
  try {
    return sessionStorage.getItem(storageKey(actor)) ?? "[]";
  } catch {
    return "[]";
  }
}

function read(raw: string): Checkpoint[] {
  try {
    return v.parse(checkpoints, JSON.parse(raw));
  } catch {
    return [];
  }
}

function save(actor: string, values: Checkpoint[]) {
  const raw = JSON.stringify(values);
  try {
    if (values.length) sessionStorage.setItem(storageKey(actor), raw);
    else sessionStorage.removeItem(storageKey(actor));
    fallback.delete(actor);
  } catch {
    fallback.set(actor, raw);
  }
  window.dispatchEvent(new Event(event));
}

function subscribe(notify: () => void) {
  window.addEventListener(event, notify);
  return () => window.removeEventListener(event, notify);
}

export function useTrashCheckpoints(actor: string) {
  const raw = useSyncExternalStore(subscribe, () =>
    JSON.stringify(read(snapshot(actor)).filter(({ key }) => !submitting.has(key))),
  );
  return read(raw);
}

export function beginTrashSubmission(actor: string, key: string) {
  submitting.add(key);
  save(actor, [{ key }, ...read(snapshot(actor))]);
}

export function finishTrashSubmission(actor: string, key: string, groupId?: string) {
  submitting.delete(key);
  const values = read(snapshot(actor));
  // A sign-out or dismissal while the request was in flight wins.
  if (!values.some((item) => item.key === key)) return;
  save(
    actor,
    values.map((item) => (item.key === key ? { key, groupId } : item)),
  );
}

export function forgetTrashGroups(actor: string, key?: string) {
  if (key) submitting.delete(key);
  save(actor, key ? read(snapshot(actor)).filter((item) => item.key !== key) : []);
}
