import * as Haptics from 'expo-haptics';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

// A short confirmation after something was saved, shown over whichever screen comes next.

export interface ToastMessage {
  /** Changes with every toast, so the same text twice still shows twice. */
  id: number;
  text: string;
}

const VISIBLE_MS = 2400;

let current: ToastMessage | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: ToastMessage | null) {
  current = next;
  listeners.forEach(l => l());
}

/** Confirms that something worked, e.g. toast('Added to lunch'). */
export function toast(text: string) {
  clearTimeout(timer);
  set({ id: Date.now(), text });
  timer = setTimeout(() => set(null), VISIBLE_MS);
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function useToast(): ToastMessage | null {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );
}
