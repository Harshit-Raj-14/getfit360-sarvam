import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { request } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { Run } from '@/api/types';

// Finished runs. They live in the account on the server; this phone keeps a copy so they
// open without a connection, and holds what the server has not had yet.
//
// A run usually ends outdoors, often with no signal. So it is saved here first, shown at
// once, and sent when the server can be reached. The same goes for renaming and deleting.
// The copy is kept per account and survives signing out, so a run that was never sent is
// still there, and still sent, when its owner signs in again.

const KEY = 'af.runs.v2.';
const LISTED = 30;
const RETRY_EVERY_MS = 60_000;
const RENAME_SETTLE_MS = 1200;

/** A run on this phone. `unsent` is set while the server does not have it as it is here. */
type Kept = Run & { unsent?: boolean };

interface Store {
  /** Whose runs these are; null when signed out. */
  userId: string | null;
  runs: Kept[];
  /** Runs deleted here that the server has not been told about. */
  removed: string[];
  /** False until the copy on this phone has been read. */
  loaded: boolean;
}

let store: Store = { userId: null, runs: [], removed: [], loaded: false };
const listeners = new Set<() => void>();
/** Called when the server took a change, which also changes the day's activity. */
let onSent: (() => void) | null = null;

function set(changes: Partial<Store>, keep = true) {
  store = { ...store, ...changes };
  listeners.forEach(l => l());
  if (keep && store.userId && store.loaded) {
    AsyncStorage.setItem(KEY + store.userId, JSON.stringify({ runs: store.runs, removed: store.removed })).catch(() => {});
  }
}

/** A random id in the shape the server expects. It only has to be unique, not secret. */
export function newRunId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const n = Math.floor(Math.random() * 16);
    return (ch === 'x' ? n : (n & 0x3) | 0x8).toString(16);
  });
}

const send = <T>(method: string, path: string, body?: unknown) => request<T>(method, path, body, { noQueue: true });
/** The server said no for good; trying again cannot help. */
const refused = (err: unknown) => err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 401;

/** Runs the server would not take. They stay on the phone and are not sent again until the app restarts. */
const turnedDown = new Set<string>();

let syncing: Promise<void> | null = null;

/** Sends what the server has not had, then takes its list. Quietly gives up when it cannot be reached. */
export function syncRuns(): Promise<void> {
  syncing ??= (async () => {
    const userId = store.userId;
    if (!userId || !store.loaded) return;
    const mine = () => store.userId === userId;
    let sent = false;
    try {
      for (const id of [...store.removed]) {
        // Already gone on the server counts as done.
        await send('DELETE', `/runs/${id}`).catch(err => {
          if (!refused(err)) throw err;
        });
        if (!mine()) return;
        set({ removed: store.removed.filter(r => r !== id) });
        sent = true;
      }
      for (const run of store.runs.filter(r => r.unsent && !turnedDown.has(r.id))) {
        const { unsent, ...body } = run;
        // A name that was cleared is not sent empty.
        const taken = await send('POST', '/runs', { ...body, title: body.title.trim() || 'Run' }).then(
          () => true,
          err => {
            if (!refused(err)) throw err;
            return false;
          },
        );
        if (!mine()) return;
        if (!taken) {
          turnedDown.add(run.id);
          continue;
        }
        // Renamed again while this was on its way: it stays marked and goes out next time.
        set({
          runs: store.runs.map(r => (r.id === run.id && r.title === run.title ? { ...r, unsent: false } : r)),
        });
        sent = true;
      }
      const theirs = await send<Run[]>('GET', `/runs?limit=${LISTED}`);
      if (!mine()) return;
      const waiting = store.runs.filter(r => r.unsent);
      set({
        runs: [...waiting, ...theirs.filter(r => !waiting.some(w => w.id === r.id) && !store.removed.includes(r.id))].sort(
          (a, b) => b.startedAt.localeCompare(a.startedAt),
        ),
      });
    } catch {
      // No connection, or the server is down: everything is kept and tried again later.
    } finally {
      syncing = null;
      if (sent) onSent?.();
    }
  })();
  return syncing;
}

/** Opens the runs of the signed-in account. `sent` is called when the server took a change. */
export function openRuns(userId: string, sent: () => void) {
  onSent = sent;
  if (store.userId === userId) return;
  set({ userId, runs: [], removed: [], loaded: false }, false);
  AsyncStorage.getItem(KEY + userId)
    .then(raw => (raw ? (JSON.parse(raw) as Pick<Store, 'runs' | 'removed'>) : null))
    .catch(() => null)
    .then(saved => {
      if (store.userId !== userId) return;
      // A run finished while the copy was being read stays in front.
      const fresh = store.runs;
      set({
        runs: [...fresh, ...(saved?.runs ?? []).filter(r => !fresh.some(f => f.id === r.id))],
        removed: saved?.removed ?? [],
        loaded: true,
      });
      syncRuns();
    });
}

/** On sign-out. The copy on the phone stays for when this account signs in again. */
export function closeRuns() {
  onSent = null;
  set({ userId: null, runs: [], removed: [], loaded: false }, false);
}

export function addRun(run: Run) {
  set({ runs: [{ ...run, unsent: true }, ...store.runs] });
  syncRuns();
}

let renameTimer: ReturnType<typeof setTimeout> | null = null;

export function renameRun(id: string, title: string) {
  set({ runs: store.runs.map(r => (r.id === id ? { ...r, title, unsent: true } : r)) });
  // Sent once the typing stops, not on every letter.
  if (renameTimer) clearTimeout(renameTimer);
  renameTimer = setTimeout(syncRuns, RENAME_SETTLE_MS);
}

export function deleteRun(id: string) {
  set({ runs: store.runs.filter(r => r.id !== id), removed: [...store.removed, id] });
  syncRuns();
}

const waiting = () => store.runs.some(r => r.unsent && !turnedDown.has(r.id)) || store.removed.length > 0;

// Send what is waiting as soon as the phone is back online, and keep trying while the
// server itself is down.
onlineManager.subscribe(online => {
  if (online && waiting()) syncRuns();
});
setInterval(() => {
  if (waiting() && onlineManager.isOnline()) syncRuns();
}, RETRY_EVERY_MS);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The account's runs, newest first. `loaded` is false until the copy on this phone has been read. */
export function useRuns(): { runs: Kept[]; loaded: boolean } {
  const s = useSyncExternalStore(subscribe, () => store, () => store);
  return { runs: s.runs, loaded: s.loaded };
}
