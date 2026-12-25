import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError } from '@/api/errors';
import type { DayDashboard, ExerciseDay, ExerciseInput, Meal, MealInput, NutrientKey, WaterDay, WeightLog } from '@/api/types';
import { today } from './dates';
import { NUTRIENT_KEYS, sumNutrients } from './nutrition';

// Offline model
// - Reading: every answer from the server is kept on the phone (see the persisted query
//   cache in app/_layout.tsx), so screens open with the last known data when offline.
// - Writing: logging a meal, water, an activity or a weight while offline is kept in an
//   outbox, shown straight away, and sent in order once the phone is back online.
// Anything else (editing, deleting, AI analysis) needs a connection.

const OUTBOX_KEY = 'af.outbox.v1';
const RETRY_EVERY_MS = 30_000;
const LOCAL_ID = 'local-';
/** Shown on screen the moment the user taps, while the request is still on its way. */
const PENDING_ID = 'pending-';

interface Pending {
  id: string;
  method: string;
  path: string;
  body: unknown;
}

type Sender = (method: string, path: string, body?: unknown) => Promise<unknown>;

interface Status {
  online: boolean;
  /** Changes made offline that have not reached the server yet. */
  pending: number;
  syncing: boolean;
}

let queryClient: QueryClient | null = null;
let sender: Sender | null = null;
let outbox: Pending[] = [];
let status: Status = { online: true, pending: 0, syncing: false };
const listeners = new Set<() => void>();

function setStatus(changes: Partial<Status>) {
  status = { ...status, ...changes };
  listeners.forEach(l => l());
}

const saveOutbox = () => AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox)).catch(() => {});

const localId = () => `${LOCAL_ID}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const pendingId = () => `${PENDING_ID}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** True for something the server has not given a real id yet: logged offline, or still being sent. */
export const isLocalId = (id: string | undefined | null) => !!id && (id.startsWith(LOCAL_ID) || id.startsWith(PENDING_ID));

// ── what a queued write looks like on screen until it is sent ──

function patchDay(date: string, change: (day: DayDashboard) => DayDashboard) {
  queryClient?.setQueryData<DayDashboard>(['dashboard', 'day', date], day => (day ? change(day) : day));
}

function queuedMeal(input: MealInput): Meal {
  const logDate = input.logDate ?? today();
  const meal: Meal = {
    id: localId(),
    mealType: input.mealType,
    logDate,
    loggedAt: new Date().toISOString(),
    inputMethod: input.inputMethod,
    title: input.title ?? null,
    photoPath: null,
    isFavorite: false,
    totals: sumNutrients(input.items),
    items: input.items,
  };
  patchDay(logDate, day => {
    const meals = [...day.meals, meal];
    const totals = sumNutrients(meals.map(m => m.totals));
    const remaining = day.remaining && { ...day.remaining };
    if (remaining) for (const k of NUTRIENT_KEYS as NutrientKey[]) remaining[k] = (remaining[k] ?? 0) - (meal.totals[k] ?? 0);
    return {
      ...day,
      meals,
      totals,
      remaining,
      byMealType: day.byMealType?.map(m =>
        m.mealType === meal.mealType ? { ...m, totals: sumNutrients([m.totals, meal.totals]) } : m,
      ),
    };
  });
  return meal;
}

function queuedWater(input: { amountMl: number; logDate?: string }): WaterDay {
  const date = input.logDate ?? today();
  const before = queryClient?.getQueryData<WaterDay>(['water', date]);
  const goalMl = before?.goalMl ?? queryClient?.getQueryData<{ waterGoalMl: number }>(['settings'])?.waterGoalMl ?? 2500;
  // The tap already put a "pending" entry on screen; this one takes its place.
  const shown = [...(before?.logs ?? [])];
  const pending = shown.findIndex(l => l.id.startsWith(PENDING_ID) && l.amountMl === input.amountMl);
  if (pending >= 0) shown.splice(pending, 1);
  const logs = [...shown, { id: localId(), amountMl: input.amountMl, logDate: date, loggedAt: new Date().toISOString() }];
  const totalMl = logs.reduce((sum, l) => sum + l.amountMl, 0);
  patchDay(date, day => ({ ...day, water: { totalMl, goalMl, goalMet: totalMl >= goalMl } }));
  return { date, totalMl, goalMl, remainingMl: Math.max(0, goalMl - totalMl), goalMet: totalMl >= goalMl, logs };
}

function queuedExercise(input: ExerciseInput): ExerciseDay {
  const date = input.logDate ?? today();
  const before = queryClient?.getQueryData<ExerciseDay>(['exercise', date]);
  const logs = [
    ...(before?.logs ?? []),
    {
      id: localId(),
      activity: input.activity,
      title: input.title ?? null,
      intensity: input.intensity ?? null,
      durationMin: input.durationMin ?? null,
      steps: input.steps ?? null,
      caloriesKcal: input.caloriesKcal,
      logDate: date,
      loggedAt: new Date().toISOString(),
    },
  ];
  const day: ExerciseDay = {
    date,
    burnedKcal: logs.reduce((sum, l) => sum + l.caloriesKcal, 0),
    minutes: logs.reduce((sum, l) => sum + (l.durationMin ?? 0), 0),
    steps: logs.reduce((sum, l) => sum + (l.steps ?? 0), 0),
    logs,
  };
  patchDay(date, d => ({
    ...d,
    exercise: { burnedKcal: day.burnedKcal, minutes: day.minutes, steps: day.steps },
    remaining: d.remaining && { ...d.remaining, caloriesKcal: d.remaining.caloriesKcal + input.caloriesKcal },
  }));
  return day;
}

function queuedWeight(input: { weightKg: number; loggedOn?: string }): WeightLog {
  const log: WeightLog = { id: localId(), weightKg: input.weightKg, loggedOn: input.loggedOn ?? today(), remarks: null };
  queryClient?.setQueriesData<WeightLog[]>({ queryKey: ['weight'] }, list =>
    list ? [...list.filter(w => w.loggedOn !== log.loggedOn), log] : list,
  );
  return log;
}

const QUEUEABLE: Record<string, (body: any) => unknown> = {
  'POST /meals': queuedMeal,
  'POST /water': queuedWater,
  'POST /exercise': queuedExercise,
  'POST /weight': queuedWeight,
};

/** What the changes kept in the outbox reach. */
const SYNCED = [['dashboard'], ['meals'], ['water'], ['exercise'], ['weight'], ['latestWeight'], ['goals', 'progress'], ['foods', 'recent'], ['plans', 'today']];

export const NOT_QUEUED = Symbol('not queued');

/**
 * Called when a request could not reach the server. For the writes that can wait, keeps
 * the request for later and returns what the screen should show meanwhile.
 */
export function queueOffline(method: string, path: string, body: unknown): unknown {
  const build = QUEUEABLE[`${method} ${path}`];
  if (!build || !queryClient) return NOT_QUEUED;
  const shown = build(body);
  outbox.push({ id: localId(), method, path, body });
  saveOutbox();
  setStatus({ pending: outbox.length });
  return shown;
}

/** Sends everything waiting, oldest first. Stops at the first request that cannot reach the server. */
export async function syncOutbox(): Promise<void> {
  if (status.syncing || outbox.length === 0 || !sender) return;
  setStatus({ syncing: true });
  try {
    while (outbox.length > 0) {
      const next = outbox[0];
      try {
        await sender(next.method, next.path, next.body);
      } catch (err) {
        // Still unreachable, or not signed in yet (the app is still starting): keep it and try again later.
        // Rejected by the server for any other reason: it can never succeed, so drop it.
        if (err instanceof ApiError && (err.status === 0 || err.status === 401)) return;
      }
      outbox = outbox.filter(p => p.id !== next.id);
      await saveOutbox();
      setStatus({ pending: outbox.length });
    }
    // Replace what was shown meanwhile with what the server now has: only what a meal, water,
    // an activity or a weight logged offline can have changed.
    await Promise.all(SYNCED.map(queryKey => queryClient?.invalidateQueries({ queryKey })));
  } finally {
    setStatus({ syncing: false });
  }
}

/** Forgets queued changes, e.g. when the user signs out. */
export async function clearOutbox() {
  outbox = [];
  setStatus({ pending: 0 });
  await AsyncStorage.removeItem(OUTBOX_KEY).catch(() => {});
}

/**
 * Starts offline support. `send` is the API client's request function (passed in so this
 * module does not import the client); `watchNetwork` is false in the all-demo setup, which
 * never needs the network.
 */
export function initOffline(client: QueryClient, send: Sender, watchNetwork: boolean) {
  queryClient = client;
  sender = (method, path, body) => send(method, path, body);

  AsyncStorage.getItem(OUTBOX_KEY)
    .then(raw => {
      outbox = raw ? JSON.parse(raw) : [];
      // Sent once the user's session is loaded: see AuthContext.
      setStatus({ pending: outbox.length });
    })
    .catch(() => {});

  if (watchNetwork) {
    // Queries wait for the network instead of failing, and pick up again when it returns.
    onlineManager.setEventListener(setOnline =>
      NetInfo.addEventListener(state => {
        const online = state.isConnected !== false && state.isInternetReachable !== false;
        setOnline(online);
        setStatus({ online });
        if (online) syncOutbox();
      }),
    );
  }
  // Covers a server that is down while the phone itself is online.
  setInterval(() => {
    if (status.online) syncOutbox();
  }, RETRY_EVERY_MS);
}

/** Whether the phone itself has a connection, as far as it can tell. */
export const isOnline = () => status.online;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useOfflineStatus(): Status {
  return useSyncExternalStore(
    subscribe,
    () => status,
    () => status,
  );
}
