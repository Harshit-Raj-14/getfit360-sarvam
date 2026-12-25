import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { AppMode } from '@/api/dietitianTypes';

// A dietitian's account has two faces: their own tracking ("self"), which is the app as
// everyone knows it, and their practice ("dietitian"), which is a different set of screens.
// Which one this phone shows is chosen after signing in and remembered here, per account.
// Null means not chosen yet (or not loaded yet: see `loaded`).

const KEY = 'af.mode.v1';

let state: { loaded: boolean; mode: AppMode | null; userId: string | null } = { loaded: false, mode: null, userId: null };
const listeners = new Set<() => void>();

function set(next: typeof state) {
  state = next;
  listeners.forEach(l => l());
}

/** Reads the choice kept for this account. Called when someone signs in; a different account starts with no choice. */
export async function loadMode(userId: string): Promise<void> {
  if (state.loaded && state.userId === userId) return;
  let mode: AppMode | null = null;
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as { userId: string; mode: AppMode } | null;
    if (kept?.userId === userId && (kept.mode === 'self' || kept.mode === 'dietitian')) mode = kept.mode;
  } catch {
    // Nothing kept, or it cannot be read: the user is asked again.
  }
  set({ loaded: true, mode, userId });
}

export function setMode(mode: AppMode) {
  set({ ...state, loaded: true, mode });
  if (state.userId) AsyncStorage.setItem(KEY, JSON.stringify({ userId: state.userId, mode })).catch(() => {});
}

/** Forgets the choice, e.g. on signing out, so the next sign-in asks again. */
export function clearMode() {
  set({ loaded: false, mode: null, userId: null });
  AsyncStorage.removeItem(KEY).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The face chosen on this phone, and whether the kept choice has been read yet. */
export function useMode(): { loaded: boolean; mode: AppMode | null } {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}
