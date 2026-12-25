import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo, useSyncExternalStore } from 'react';
import type { DayDashboard } from '@/api/types';

// The Today page as it last was, kept on its own so it can be shown the moment the app opens,
// while the up-to-date day is on its way. The whole saved cache (see app/_layout.tsx) is much
// bigger and slower to read back, and keeps each day under its own date: the first time the
// app is opened on a new day it has nothing for it. This one small answer is read as the app
// starts, and stands in for any day until the server's answer arrives.

const KEY = 'af.lastDay.v1';

let kept: DayDashboard | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach(l => l());

/** Reads the kept day back. Called once as the app opens. */
export function loadLastDay(): void {
  AsyncStorage.getItem(KEY)
    .then(saved => {
      // Something kept since the read began is newer.
      if (!saved || kept) return;
      kept = JSON.parse(saved) as DayDashboard;
      tell();
    })
    .catch(() => {});
}

/** Keeps the day just received from the server. */
export function rememberDay(day: DayDashboard): void {
  if (kept === day) return;
  kept = day;
  AsyncStorage.setItem(KEY, JSON.stringify(day)).catch(() => {});
}

/** Forgets the kept day: the next person to sign in on this phone must not see it. */
export function clearLastDay(): void {
  kept = null;
  AsyncStorage.removeItem(KEY).catch(() => {});
  tell();
}

/**
 * What to show for a date while its own answer is not here: the kept day itself when it is
 * that date; for a later date, the same goals with nothing eaten, drunk or done yet.
 */
function standIn(date: string): DayDashboard | null {
  if (!kept || kept.date > date) return null;
  if (kept.date === date) return kept;
  const zero = { ...kept.totals, caloriesKcal: 0, proteinG: 0, carbsG: 0, fatG: 0, sugarG: 0, fiberG: 0, sodiumMg: 0 };
  return {
    ...kept,
    date,
    totals: zero,
    remaining: kept.targets,
    meals: [],
    byMealType: [],
    macroSplit: undefined,
    water: kept.water && { totalMl: 0, goalMl: kept.water.goalMl, goalMet: false },
    exercise: kept.exercise && { burnedKcal: 0, minutes: 0, steps: 0 },
    fast: null,
    // A timed fast still going carries over into the new day.
    activeFast: kept.activeFast?.running ? kept.activeFast : null,
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => kept;

/** The stand-in for a date, updated once the kept day has been read back. */
export function useLastDay(date: string): DayDashboard | null {
  const day = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => (day ? standIn(date) : null), [day, date]);
}
