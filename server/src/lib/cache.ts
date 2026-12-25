// Answers that are the same for every user (the team's switches, the shelves, the ideas) are
// kept in memory for a short while, so a busy moment asks the database for them once and not
// once per request.
//
// This is per server instance. On a serverless host there are several instances and each
// keeps its own copy: a change made through one reaches the others when their copy runs
// out, never later than the time given here. Nothing is kept that is one user's own.

interface Entry {
  value: Promise<unknown>;
  expires: number;
}

const entries = new Map<string, Entry>();
const MAX_ENTRIES = 500;

/**
 * The answer kept under `key`, or `load()` when there is none or it has run out. Requests
 * that arrive while it is being loaded share the one load. A load that fails is not kept.
 */
export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T>;

  if (entries.size >= MAX_ENTRIES) entries.clear();
  const value = load();
  const entry: Entry = { value, expires: Date.now() + ttlMs };
  entries.set(key, entry);
  value.catch(() => {
    if (entries.get(key) === entry) entries.delete(key);
  });
  return value;
}

/** Forgets what is kept under every key that starts with `prefix`, on this instance. Call after changing what it holds. */
export function forget(prefix: string): void {
  for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key);
}
