import * as Haptics from 'expo-haptics';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

// A moment of celebration over whichever screen is showing, when a goal for the day is reached.

/** How long the celebration stays on screen. */
export const CELEBRATION_MS = 2000;

/** Which goal was reached: each has its own words and its own show. */
export type CelebrationKind = 'water' | 'calories';

export interface Celebration {
  /** Changes with every celebration, so one straight after another still plays. */
  id: number;
  kind: CelebrationKind;
}

let current: Celebration | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: Celebration | null) {
  current = next;
  listeners.forEach(l => l());
}

/** Plays a celebration once. */
export function celebrate(kind: CelebrationKind) {
  clearTimeout(timer);
  set({ id: Date.now(), kind });
  timer = setTimeout(() => set(null), CELEBRATION_MS);
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function useCelebration(): Celebration | null {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );
}
