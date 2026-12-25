import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pedometer } from 'expo-sensors';
import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';
import type { Run } from '@/api/types';
import { stepRecorder } from '../../modules/step-recorder';
import { addDays, fromYmd, today } from './dates';
import { stepCalories } from './exercise';

// The steps the phone counts on its own, turned into calories burned for the day.
//
// The phone keeps counting whether or not this app is open, and the app reads the day's
// total when it is opened:
// - iPhone: from the phone's motion chip.
// - Android: from the record Google Play services keeps of the phone's own step sensor
//   (modules/step-recorder). It starts when the user switches counting on, goes on while the
//   app is closed, needs no other app, and holds ten days. Steps taken before it was
//   switched on are not in it.
// - Android, when that record cannot be used (no Google Play services, or it fails): from
//   Health Connect, where Google Fit, Samsung Health or a watch put their steps. If nothing
//   on the phone writes steps there, the count stays at zero.
// A browser and Expo Go on Android have none of these, so there the option is not offered.
//
// Steps taken during a tracked run are counted as steps but earn no calories here: the run
// already has its own, worked out from its distance.

const ON_KEY = 'af.steps.on';
/** How many days back a missed day is still read and sent. An iPhone keeps seven. */
const CATCH_UP_DAYS = 6;

export type StepsState =
  /** Not switched on by the user. */
  | 'off'
  | 'on'
  /** Switched on, but the user said no to the permission. */
  | 'denied'
  /** Android: Health Connect is missing or needs an update. */
  | 'needsHealthConnect'
  /** This phone or this build cannot count steps. */
  | 'unsupported';

let state: StepsState = Platform.OS === 'ios' || Platform.OS === 'android' ? 'off' : 'unsupported';
/** False until the saved choice has been read. */
let ready = state === 'unsupported';
const listeners = new Set<() => void>();

function setState(next: StepsState) {
  state = next;
  ready = true;
  listeners.forEach(l => l());
}

export function useStepsState(): { state: StepsState; ready: boolean } {
  const s = useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
  return { state: s, ready };
}

// Health Connect exists on Android only, so it is loaded only there and only when needed.
const healthConnect = () => import('react-native-health-connect');
const READ_STEPS = { accessType: 'read', recordType: 'Steps' } as const;

/** Android: where steps are read from, and so whose permission "Open settings" leads to. */
let source: 'recorder' | 'healthConnect' = 'recorder';
/** Android: whether Health Connect can be read, once that has been looked at. */
let healthConnectOn: boolean | null = null;

/**
 * Android: the phone's own record of its steps. Needs the physical-activity permission, then
 * a subscription, which is renewed each time: Play services may have dropped it since.
 */
async function recorderAccess(ask: boolean): Promise<'on' | 'denied' | 'unavailable'> {
  try {
    if (!stepRecorder?.isAvailable()) return 'unavailable';
    const res = ask ? await Pedometer.requestPermissionsAsync() : await Pedometer.getPermissionsAsync();
    if (!res.granted) return 'denied';
    await stepRecorder.subscribe();
    return 'on';
  } catch {
    return 'unavailable';
  }
}

async function healthConnectAccess(ask: boolean): Promise<StepsState> {
  try {
    const hc = await healthConnect();
    const status = await hc.getSdkStatus();
    if (status === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE) return 'unsupported';
    if (status !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return 'needsHealthConnect';
    if (!(await hc.initialize())) return 'unsupported';
    const granted = ask ? await hc.requestPermission([READ_STEPS]) : await hc.getGrantedPermissions();
    healthConnectOn = granted.some(p => p.accessType === 'read' && p.recordType === 'Steps');
    return healthConnectOn ? 'on' : 'denied';
  } catch {
    // The piece that reads Health Connect is not in this build (Expo Go).
    return 'unsupported';
  }
}

/** Whether steps can be read right now. With `ask`, shows the permission question if needed. */
async function access(ask: boolean): Promise<StepsState> {
  try {
    if (Platform.OS === 'ios') {
      if (!(await Pedometer.isAvailableAsync())) return 'unsupported';
      const res = ask ? await Pedometer.requestPermissionsAsync() : await Pedometer.getPermissionsAsync();
      return res.granted ? 'on' : 'denied';
    }
    const recorded = await recorderAccess(ask);
    if (recorded === 'on') {
      source = 'recorder';
      return 'on';
    }
    // The fallback. Someone who has just said no to one question is not shown a second one,
    // but Health Connect is still used if it was allowed before.
    const fallback = await healthConnectAccess(ask && recorded === 'unavailable');
    if (fallback === 'on' || recorded === 'unavailable') {
      source = 'healthConnect';
      return fallback;
    }
    source = 'recorder';
    return 'denied';
  } catch {
    // The piece that reads steps is not in this build (Expo Go).
    return 'unsupported';
  }
}

if (!ready) {
  AsyncStorage.getItem(ON_KEY)
    .then(on => (on === '1' ? access(false) : 'off'))
    .catch(() => 'off' as const)
    .then(setState);
}

/** Switches step counting on, asking for the permission. Returns where that left things. */
export async function turnStepsOn(): Promise<StepsState> {
  const next = await access(true);
  // Remembered even when refused, so the screen can say what is in the way.
  if (next !== 'unsupported') await AsyncStorage.setItem(ON_KEY, '1').catch(() => {});
  setState(next);
  return next;
}

export async function turnStepsOff() {
  await AsyncStorage.removeItem(ON_KEY).catch(() => {});
  // Off means the phone stops keeping steps for the app, not only that the app stops reading them.
  if (Platform.OS === 'android' && source === 'recorder') stepRecorder?.unsubscribe().catch(() => {});
  sent.clear();
  setState('off');
}

/** Where the permission can be given after it was refused. */
export function openStepsSettings() {
  if (Platform.OS === 'android' && source === 'healthConnect') {
    healthConnect()
      .then(hc => hc.openHealthConnectSettings())
      .catch(() => {});
  } else Linking.openSettings().catch(() => {});
}

/** Steps the phone counted between two moments. */
async function stepsBetween(from: Date, to: Date): Promise<number> {
  if (to <= from) return 0;
  if (Platform.OS === 'ios') return (await Pedometer.getStepCountAsync(from, to)).steps;
  if (source === 'recorder' && stepRecorder) {
    try {
      return await stepRecorder.stepsBetween(from.getTime(), to.getTime());
    } catch (e) {
      // The phone's own record could not be read: Health Connect instead, if the user allowed it.
      healthConnectOn ??= (await healthConnectAccess(false)) === 'on';
      if (!healthConnectOn) throw e;
    }
  }
  const hc = await healthConnect();
  const result = await hc.aggregateRecord({
    recordType: 'Steps',
    timeRangeFilter: { operator: 'between', startTime: from.toISOString(), endTime: to.toISOString() },
  });
  return Math.round(result.COUNT_TOTAL ?? 0);
}

export interface DaySteps {
  date: string;
  steps: number;
  /** For the steps that were not part of a tracked run. */
  caloriesKcal: number;
}

/** When a run ended: the time of its last point. */
const runEnd = (run: Run) => new Date(Math.max(run.route[run.route.length - 1]?.t ?? 0, Date.parse(run.startedAt)));

async function readDay(date: string, weightKg: number, runs: Run[]): Promise<DaySteps> {
  const from = fromYmd(date);
  const to = new Date(Math.min(fromYmd(addDays(date, 1)).getTime(), Date.now()));
  const steps = await stepsBetween(from, to);
  let onRuns = 0;
  for (const run of runs.filter(r => r.logDate === date)) {
    onRuns += await stepsBetween(new Date(run.startedAt), runEnd(run)).catch(() => 0);
  }
  return { date, steps, caloriesKcal: stepCalories(Math.max(0, steps - onRuns), weightKg) };
}

/** What was last sent for each day, so an unchanged count is not sent again. */
const sent = new Map<string, string>();
let lastDay: string | null = null;
let syncing = false;

/** On sign-out: the next account on this phone is sent its steps afresh. */
export function forgetStepsSent() {
  sent.clear();
}

/**
 * Reads the day's steps and hands every day whose numbers changed to `send`. A day the app
 * was not opened at the end of is finished off the next time it is. Does nothing unless
 * step counting is on.
 */
export async function syncSteps(weightKg: number, runs: Run[], send: (day: DaySteps) => Promise<unknown>): Promise<void> {
  if (state !== 'on' || syncing) return;
  syncing = true;
  try {
    const now = today();
    lastDay ??= await AsyncStorage.getItem(`${ON_KEY}.day`).catch(() => null);
    const earliest = addDays(now, -CATCH_UP_DAYS);
    // From the last day sent, which may not have been over when it was.
    let date = lastDay && lastDay > earliest ? lastDay : lastDay ? earliest : now;
    for (; date <= now; date = addDays(date, 1)) {
      const day = await readDay(date, weightKg, runs);
      const key = `${day.steps}:${day.caloriesKcal}`;
      // Nothing walked on an earlier day is not worth an entry; today's zero may replace a wrong count.
      if (sent.get(date) === key || (day.steps === 0 && date !== now && !sent.has(date))) continue;
      await send(day);
      sent.set(date, key);
    }
    if (lastDay !== now) {
      lastDay = now;
      AsyncStorage.setItem(`${ON_KEY}.day`, now).catch(() => {});
    }
  } catch {
    // Could not read the steps or reach the server: tried again the next time the app is opened.
  } finally {
    syncing = false;
  }
}
