import AsyncStorage from '@react-native-async-storage/async-storage';
import { copyAsync, deleteAsync, documentDirectory, makeDirectoryAsync } from 'expo-file-system/legacy';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

// Meal photos live on this phone only. The server never stores them: a photo is sent once
// to be read by the AI and then dropped. Here each photo is copied into the app's own folder
// and remembered against its meal, so the diary can show it. They do not follow the user to
// another phone, and are removed when the app is uninstalled or the user signs out.

const INDEX_KEY = 'af.mealPhotos.v1';
const FOLDER = `${documentDirectory ?? ''}meal-photos/`;
// A browser has no folder of its own to keep files in, so there photos last until the page is closed.
const persistent = Platform.OS !== 'web' && !!documentDirectory;

/** Meal id -> where its photo is on this device. */
let photos: Record<string, string> = {};
const listeners = new Set<() => void>();

function set(next: Record<string, string>) {
  photos = next;
  listeners.forEach(l => l());
  if (persistent) AsyncStorage.setItem(INDEX_KEY, JSON.stringify(photos)).catch(() => {});
}

if (persistent) {
  AsyncStorage.getItem(INDEX_KEY)
    .then(raw => {
      if (raw) {
        photos = { ...JSON.parse(raw), ...photos };
        listeners.forEach(l => l());
      }
    })
    .catch(() => {});
}

/** Keeps `uri` as the photo of a meal, replacing any earlier one. */
export async function saveMealPhoto(mealId: string, uri: string): Promise<void> {
  if (!persistent) return set({ ...photos, [mealId]: uri });
  const kept = `${FOLDER}${mealId}.jpg`;
  try {
    await makeDirectoryAsync(FOLDER, { intermediates: true });
    await deleteAsync(kept, { idempotent: true });
    // The picked photo sits in a temporary folder the system may clear; this copy stays.
    await copyAsync({ from: uri, to: kept });
    set({ ...photos, [mealId]: kept });
  } catch {
    // Not being able to keep the photo must not stop the meal from being saved.
  }
}

export async function removeMealPhoto(mealId: string): Promise<void> {
  const uri = photos[mealId];
  if (!uri) return;
  const { [mealId]: _gone, ...rest } = photos;
  set(rest);
  if (persistent) await deleteAsync(uri, { idempotent: true }).catch(() => {});
}

/** Removes every kept photo, e.g. when the user signs out. */
export async function clearMealPhotos(): Promise<void> {
  set({});
  if (persistent) await deleteAsync(FOLDER, { idempotent: true }).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Every meal's photo on this device, by meal id. */
export function useMealPhotos(): Record<string, string> {
  return useSyncExternalStore(
    subscribe,
    () => photos,
    () => photos,
  );
}

/** The photo kept for one meal, or null. */
export function useMealPhoto(mealId: string | null | undefined): string | null {
  const all = useMealPhotos();
  return (mealId && all[mealId]) || null;
}
