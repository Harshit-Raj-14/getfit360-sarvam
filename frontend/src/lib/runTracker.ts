import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Pedometer } from 'expo-sensors';
import * as TaskManager from 'expo-task-manager';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { toYmd } from './dates';
import { DEFAULT_WEIGHT_KG } from './exercise';
import { notifyNow } from './reminders';
import { addRun, newRunId } from './runs';
import {
  bearing,
  defaultRunTitle,
  distanceBetween,
  elevationGain,
  highestPointM,
  IDLE_STOP_M,
  IDLE_STOP_MS,
  kindName,
  KINDS,
  MAX_ACCURACY_M,
  MIN_RUN_M,
  routeLength,
  type Run,
  runCalories,
  type RunKind,
  type RunPoint,
  stepFrom,
  topSpeedKmh,
} from './run';
import { toast } from './toast';

// The run being tracked. Finished runs are kept by lib/runs.ts.
//
// Everything here is measured by the phone: the server is not involved until a finished run
// is saved to it. While a run is on, the phone's location arrives in one of two ways. In the
// installed app a location task keeps running with the screen off or the app in the
// background (on Android behind a "Tracking your run" notification). In a browser and in
// Expo Go that is not available, so the location is followed only while the screen is open.
//
// A run that is on is also kept on the phone as it goes, so closing the app (or the phone
// ending it) does not lose it: on Android the tracking goes on behind its notification, and
// whenever the app's code starts again the run is read back and carries on from where it was.

const RUN_TASK = 'af.run.location';
/** A long route is thinned to this many points before it is kept, so storage stays small. */
const MAX_STORED_POINTS = 600;
/** A height the phone is less sure of than this is not used for the climb. */
const MAX_ALTITUDE_ACCURACY_M = 12;
/** Slower than this the phone's own compass reading of the direction of travel is not trusted. */
const MIN_HEADING_SPEED_MPS = 0.5;
const IDLE_CHECK_EVERY_MS = 60_000;
/** Where the run that is on is kept on the phone. */
const SAVED_KEY = 'af.run.tracking.v1';
/** The run is written to the phone at most this often while it goes; at once when it starts, pauses or ends. */
const SAVE_EVERY_MS = 5000;

export type RunStatus = 'idle' | 'running' | 'paused';

export interface Tracking {
  status: RunStatus;
  /** What is being tracked. */
  kind: RunKind;
  points: RunPoint[];
  distanceM: number;
  startedAt: number | null;
  /** Moving time banked before the stretch now running. */
  movedMs: number;
  /** When the stretch now running began; null while paused. */
  resumedAt: number | null;
  seg: number;
  /** How sure the phone is of its position, in metres. Null before the first reading. */
  accuracyM: number | null;
  /** Where the phone is now, also before the run starts. */
  here: { lat: number; lng: number } | null;
  /** Which way the user is moving, in degrees from north. Null until they have moved. */
  heading: number | null;
  /** Steps counted since the start, without the pauses. Null when this phone cannot count them. */
  steps: number | null;
}

const IDLE: Tracking = {
  status: 'idle',
  kind: 'run',
  points: [],
  distanceM: 0,
  startedAt: null,
  movedMs: 0,
  resumedAt: null,
  seg: 0,
  accuracyM: null,
  here: null,
  heading: null,
  steps: null,
};

let tracking: Tracking = IDLE;
const trackingListeners = new Set<() => void>();

function setTracking(next: Tracking) {
  const was = tracking.status;
  tracking = next;
  trackingListeners.forEach(l => l());
  if (next.status !== was) save();
  else if (next.status !== 'idle') saveSoon();
}

export function useTracking(): Tracking {
  return useSyncExternalStore(
    l => {
      trackingListeners.add(l);
      return () => trackingListeners.delete(l);
    },
    () => tracking,
    () => tracking,
  );
}

/** Seconds spent moving so far. */
export function movingSeconds(t: Tracking, now = Date.now()): number {
  return (t.movedMs + (t.resumedAt !== null ? now - t.resumedAt : 0)) / 1000;
}

// ── standing still ──
// The last spot the user was seen to leave, and when. Thirty minutes without getting 30 m
// away from it means the run was forgotten, and it is ended there.

let anchor: { lat: number; lng: number } | null = null;
let anchorAt = 0;
let idleTimer: ReturnType<typeof setInterval> | null = null;
/** The user's weight, for the calories of a run the app has to end by itself. */
let weightForRun = DEFAULT_WEIGHT_KG;

function watchForStandingStill(on: boolean) {
  if (idleTimer) clearInterval(idleTimer);
  // The timer covers a phone lying still, which sends no new location to notice it by.
  idleTimer = on ? setInterval(endIfLeftOn, IDLE_CHECK_EVERY_MS) : null;
}

function endIfLeftOn() {
  if (tracking.status === 'idle' || !anchorAt || Date.now() - anchorAt < IDLE_STOP_MS) return;
  const t = tracking;
  const stoppedAt = anchorAt;
  // What came after the user stopped is wander in the reading, not part of the route.
  const points = t.points.filter(p => p.t <= stoppedAt);
  const kept: Tracking = {
    ...t,
    points,
    distanceM: routeLength(points),
    // The clock stops where the moving did, not half an hour later.
    movedMs: t.movedMs + (t.resumedAt !== null ? Math.max(0, stoppedAt - t.resumedAt) : 0),
    resumedAt: null,
    status: 'paused',
  };
  finalize(kept, weightForRun).then(run => {
    const what = KINDS[t.kind].noun;
    const message = run
      ? `Your ${what} was ended and saved: you had not moved for 30 minutes.`
      : `Your ${what} was ended: you had not moved for 30 minutes, and it was too short to save.`;
    toast(message);
    notifyNow(`${kindName(t.kind)} ended`, message);
  });
}

// ── steps ──

let stepSub: { remove: () => void } | null = null;
/** The counter's own running total at its last report. */
let lastStepReading = 0;

async function startCountingSteps() {
  stopCountingSteps();
  // Pedalling is not walking: a ride is tracked without steps.
  if (Platform.OS === 'web' || !KINDS[tracking.kind].steps) return;
  try {
    if (!(await Pedometer.isAvailableAsync())) return;
    const permission = await Pedometer.requestPermissionsAsync();
    if (!permission.granted || tracking.status === 'idle') return;
    lastStepReading = 0;
    // A run read back after the app was closed keeps the steps it had.
    setTracking({ ...tracking, steps: tracking.steps ?? 0 });
    stepSub = Pedometer.watchStepCount(({ steps }) => {
      const taken = Math.max(0, steps - lastStepReading);
      lastStepReading = steps;
      // Steps taken while paused are not part of the run.
      if (tracking.status === 'running' && taken > 0) setTracking({ ...tracking, steps: (tracking.steps ?? 0) + taken });
    });
  } catch {
    // No step counter on this phone or in this build: the run is tracked without steps.
  }
}

function stopCountingSteps() {
  stepSub?.remove();
  stepSub = null;
}

function ingest(locations: Location.LocationObject[]) {
  if (!locations.length) return;
  const latest = locations[locations.length - 1];
  const here = { lat: latest.coords.latitude, lng: latest.coords.longitude };
  let points = tracking.points;
  let distanceM = tracking.distanceM;
  let heading = tracking.heading;
  if (tracking.status === 'running') {
    for (const loc of locations) {
      const point: RunPoint = { lat: loc.coords.latitude, lng: loc.coords.longitude, t: loc.timestamp, seg: tracking.seg };
      const { altitude, altitudeAccuracy } = loc.coords;
      if (altitude != null && (altitudeAccuracy == null || altitudeAccuracy <= MAX_ALTITUDE_ACCURACY_M)) point.alt = Math.round(altitude * 10) / 10;
      const last = points[points.length - 1];
      const step = stepFrom(last, point, loc.coords.accuracy, tracking.kind);
      if (!step.keep) continue;
      if (last && step.metres > 0) heading = bearing(last, point);
      points = [...points, point];
      distanceM += step.metres;
    }
  }
  // The phone's own reading of the direction is fresher than one worked out from two points, while it is moving.
  if (latest.coords.heading != null && latest.coords.heading >= 0 && (latest.coords.speed ?? 0) >= MIN_HEADING_SPEED_MPS) heading = latest.coords.heading;

  if (tracking.status !== 'idle') {
    const sure = latest.coords.accuracy == null || latest.coords.accuracy <= MAX_ACCURACY_M;
    if (!anchor || (sure && distanceBetween(anchor, here) >= IDLE_STOP_M)) {
      anchor = here;
      anchorAt = Date.now();
    }
  }
  setTracking({ ...tracking, points, distanceM, heading, accuracyM: latest.coords.accuracy, here });
  // A phone woken after a long sleep finds out here that the run was left on.
  endIfLeftOn();
}

// Has to be defined when the file loads, not inside a screen: the phone can start the app's
// code in the background just to hand it a location.
let taskReady = false;
if (Platform.OS !== 'web') {
  try {
    TaskManager.defineTask<{ locations: Location.LocationObject[] }>(RUN_TASK, async ({ data, error }) => {
      if (error || !data?.locations) return;
      // The app's code may have just been started to hand over this location: the run is read back first.
      await restored;
      ingest(data.locations);
    });
    taskReady = true;
  } catch {
    // No task support here (Expo Go): the screen follows the location itself.
  }
}

const WATCH_OPTIONS = { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 2 };

let watcher: Location.LocationSubscription | null = null;
let watchWanted = false;
let backgroundOn = false;

async function watchInForeground() {
  if (watcher) return;
  const sub = await Location.watchPositionAsync(WATCH_OPTIONS, loc => ingest([loc]));
  // The screen may have closed, or the background task taken over, while this was starting.
  if (!watchWanted || backgroundOn || watcher) sub.remove();
  else watcher = sub;
}

async function stopBackground() {
  backgroundOn = false;
  if (!taskReady) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RUN_TASK)) await Location.stopLocationUpdatesAsync(RUN_TASK);
  } catch {
    // Nothing was running.
  }
}

async function startBackground(): Promise<boolean> {
  if (!taskReady) return false;
  try {
    await Location.startLocationUpdatesAsync(RUN_TASK, {
      ...WATCH_OPTIONS,
      activityType: Location.ActivityType.Fitness,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: `Tracking your ${KINDS[tracking.kind].noun}`,
        notificationBody: 'Still recording your route. Tap to go back to it.',
        // Closing the app, on purpose or by mistake, does not end the run: it goes on behind the
        // notification, and tapping that opens the app back on the run.
        killServiceOnDestroy: false,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export type LocationAccess = 'granted' | 'denied' | 'blocked' | 'off';

/** Asks for the location while the app is in use. "blocked" means it has to be allowed in Settings. */
export async function askForLocation(): Promise<LocationAccess> {
  try {
    const res = await Location.requestForegroundPermissionsAsync();
    if (!res.granted) return res.canAskAgain ? 'denied' : 'blocked';
    if (Platform.OS !== 'web' && !(await Location.hasServicesEnabledAsync())) return 'off';
    return 'granted';
  } catch {
    return 'denied';
  }
}

/** Follows the location while the run screen is open, so it is ready before the start. */
export async function openTracker(): Promise<void> {
  watchWanted = true;
  await restored;
  // Tracking left on by a run that was cut off when the app was closed.
  if (tracking.status === 'idle') await stopBackground();
  if (!backgroundOn) await watchInForeground();
}

/** Call when the run screen closes. A run that is on keeps going in the background. */
export function closeTracker() {
  watchWanted = false;
  watcher?.remove();
  watcher = null;
  if (tracking.status === 'idle') setTracking(IDLE);
}

/** Starts tracking. `weightKg` is kept for the calories, in case the app has to end the run itself. */
export async function startRun(kind: RunKind, weightKg: number): Promise<void> {
  const now = Date.now();
  weightForRun = weightKg;
  anchor = tracking.here;
  anchorAt = now;
  setTracking({ ...IDLE, status: 'running', kind, startedAt: now, resumedAt: now, accuracyM: tracking.accuracyM, here: tracking.here, heading: tracking.heading });
  watchForStandingStill(true);
  startCountingSteps();
  if (await startBackground()) {
    backgroundOn = true;
    watcher?.remove();
    watcher = null;
  }
}

export function pauseRun() {
  if (tracking.status !== 'running') return;
  setTracking({ ...tracking, status: 'paused', movedMs: tracking.movedMs + (Date.now() - tracking.resumedAt!), resumedAt: null });
}

export function resumeRun() {
  if (tracking.status !== 'paused') return;
  // Coming back to it is a sign of life: the half hour starts again.
  anchorAt = Date.now();
  setTracking({ ...tracking, status: 'running', resumedAt: Date.now(), seg: tracking.seg + 1 });
}

/** Puts the tracker back to rest, keeping what it knows of where the phone is. */
async function rest(t: Tracking) {
  setTracking({ ...IDLE, accuracyM: t.accuracyM, here: t.here, heading: t.heading });
  watchForStandingStill(false);
  stopCountingSteps();
  anchor = null;
  anchorAt = 0;
  await stopBackground();
  if (watchWanted) watchInForeground().catch(() => {});
}

/** Ends the run without keeping it. */
export async function discardRun(): Promise<void> {
  await rest(tracking);
}

/** Six decimals of a degree is about 10 cm: finer than GPS, and much shorter to store. */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Keeps every n-th point, and always the two ends of each stretch. */
function thin(points: RunPoint[]): RunPoint[] {
  if (points.length <= MAX_STORED_POINTS) return points;
  const every = Math.ceil(points.length / MAX_STORED_POINTS);
  return points.filter(
    (p, i) => i % every === 0 || i === points.length - 1 || points[i - 1].seg !== p.seg || points[i + 1].seg !== p.seg,
  );
}

/** Ends the run as it stands in `t` and saves it, unless it was too short to be one. */
async function finalize(t: Tracking, weightKg: number): Promise<Run | null> {
  await rest(t);
  if (t.status === 'idle' || t.startedAt === null || t.distanceM < MIN_RUN_M) return null;

  const started = new Date(t.startedAt);
  const durationS = Math.max(1, Math.floor(movingSeconds(t)));
  const run: Run = {
    id: newRunId(),
    kind: t.kind,
    title: defaultRunTitle(started, t.kind),
    logDate: toYmd(started),
    startedAt: started.toISOString(),
    distanceM: Math.round(t.distanceM),
    durationS,
    caloriesKcal: runCalories(t.distanceM, durationS, weightKg, t.kind),
    route: thin(t.points).map(p => ({ ...p, lat: round6(p.lat), lng: round6(p.lng), t: Math.round(p.t) })),
    // Worked out from every reading, before the route is thinned.
    ...(t.steps !== null ? { steps: t.steps } : {}),
    ...(elevationGain(t.points) !== null ? { elevationGainM: elevationGain(t.points)! } : {}),
    ...(topSpeedKmh(t.points) !== null ? { maxSpeedKmh: topSpeedKmh(t.points)! } : {}),
    ...(highestPointM(t.points) !== null ? { maxElevationM: highestPointM(t.points)! } : {}),
  };
  addRun(run);
  return run;
}

/**
 * Ends the run and saves it. Returns null, keeping nothing, when it was too
 * short to be a run.
 */
export function finishRun(weightKg: number): Promise<Run | null> {
  return finalize(tracking, weightKg);
}

// ── kept on the phone ──

interface Saved {
  tracking: Tracking;
  weightKg: number;
  anchor: { lat: number; lng: number } | null;
  anchorAt: number;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function save() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (tracking.status === 'idle') {
    AsyncStorage.removeItem(SAVED_KEY).catch(() => {});
    return;
  }
  const saved: Saved = { tracking, weightKg: weightForRun, anchor, anchorAt };
  AsyncStorage.setItem(SAVED_KEY, JSON.stringify(saved)).catch(() => {});
}

function saveSoon() {
  if (!saveTimer) saveTimer = setTimeout(save, SAVE_EVERY_MS);
}

/** Reads back a run that was on when the app's code last stopped, and carries it on. */
async function restore(): Promise<void> {
  let saved: Saved | null = null;
  try {
    saved = JSON.parse((await AsyncStorage.getItem(SAVED_KEY)) ?? 'null') as Saved | null;
  } catch {
    // Nothing kept, or it cannot be read.
  }
  // A run started while this was being read is the one that counts.
  if (!saved?.tracking || saved.tracking.status === 'idle' || tracking.status !== 'idle') return;
  weightForRun = saved.weightKg || DEFAULT_WEIGHT_KG;
  anchor = saved.anchor;
  anchorAt = saved.anchorAt;
  tracking = { ...IDLE, ...saved.tracking };
  trackingListeners.forEach(l => l());
  watchForStandingStill(true);
  startCountingSteps();
  // Android keeps the tracking going behind its notification; where it was stopped, it starts again.
  backgroundOn = taskReady && (await Location.hasStartedLocationUpdatesAsync(RUN_TASK).catch(() => false));
  if (!backgroundOn && (await startBackground())) backgroundOn = true;
  if (backgroundOn) {
    watcher?.remove();
    watcher = null;
  }
  // Left on for half an hour without moving, it ends now.
  endIfLeftOn();
}

/** Done once a run kept on the phone, if there was one, has been read back. */
export const restored: Promise<void> = restore().catch(() => {});
