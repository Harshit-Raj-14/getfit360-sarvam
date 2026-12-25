import type { MaterialCommunityIcons } from '@expo/vector-icons';
import type { Run, RunKind, RunPoint } from '@/api/types';

// A tracked run, walk or bike ride: the route, and the distance, time and pace worked out from it.

export type { Run, RunKind, RunPoint };

/** What was tracked; a run when it was saved before walks existed. */
export const kindOf = (run: Pick<Run, 'kind'>): RunKind => run.kind ?? 'run';

export interface KindInfo {
  /** On buttons and choices: "Run", "Walk", "Cycle". */
  label: string;
  /** In a sentence: "your run", "Morning ride". */
  noun: string;
  /** While it is on: "Running". */
  doing: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /** The exercise log it is saved as. */
  activity: 'running' | 'walking' | 'cycling';
  /** Shown as km/h instead of minutes per km, the way cyclists read it. */
  speed: boolean;
  /** The phone's step counter means something for it. */
  steps: boolean;
  /** Shows the top speed and the highest point. */
  peaks: boolean;
}

export const KINDS: Record<RunKind, KindInfo> = {
  run: { label: 'Run', noun: 'run', doing: 'Running', icon: 'run-fast', activity: 'running', speed: false, steps: true, peaks: true },
  walk: { label: 'Walk', noun: 'walk', doing: 'Walking', icon: 'walk', activity: 'walking', speed: false, steps: true, peaks: false },
  ride: { label: 'Cycle', noun: 'ride', doing: 'Cycling', icon: 'bike', activity: 'cycling', speed: true, steps: false, peaks: true },
};

/** In the order they are offered. */
export const KIND_LIST = Object.keys(KINDS) as RunKind[];

/** A kind from a link or a saved value; anything else is a run. */
export const readKind = (value: unknown): RunKind => (typeof value === 'string' && value in KINDS ? (value as RunKind) : 'run');

/** "Run", "Walk" or "Ride": the name on its own, with a capital. */
export const kindName = (kind: RunKind) => KINDS[kind].noun[0].toUpperCase() + KINDS[kind].noun.slice(1);

/** The kind a saved exercise log was tracked as. */
export const kindOfActivity = (activity: string | null | undefined): RunKind | null =>
  KIND_LIST.find(k => KINDS[k].activity === activity) ?? null;

/** Shorter than this is a test tap, not a run, walk or ride, and is not saved. */
export const MIN_RUN_M = 30;

const EARTH_RADIUS_M = 6371000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Metres between two points on the ground. */
export function distanceBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

// GPS wanders by a few metres even when standing still, and now and then jumps far away.
// Readings that are too vague, too close to the last one, or too fast to be real are dropped.
export const MAX_ACCURACY_M = 35;
const MIN_STEP_M = 3;
/** 12 m/s is faster than a sprint; 25 m/s (90 km/h) is faster than a bike goes downhill. */
const MAX_SPEED_MPS: Record<RunKind, number> = { run: 12, walk: 12, ride: 25 };

/** Whether a new reading should join the route after `last`, and how far it moved. */
export function stepFrom(last: RunPoint | undefined, next: RunPoint, accuracyM: number | null, kind: RunKind = 'run'): { keep: boolean; metres: number } {
  if (accuracyM !== null && accuracyM > MAX_ACCURACY_M) return { keep: false, metres: 0 };
  // The first point of the run, or the first one after a pause.
  if (!last || last.seg !== next.seg) return { keep: true, metres: 0 };
  const metres = distanceBetween(last, next);
  const seconds = (next.t - last.t) / 1000;
  if (metres < MIN_STEP_M) return { keep: false, metres: 0 };
  if (seconds <= 0 || metres / seconds > MAX_SPEED_MPS[kind]) return { keep: false, metres: 0 };
  return { keep: true, metres };
}

// A run or walk left on by mistake is ended by the app: when the phone has not moved this
// far from one spot for this long, it stops there and keeps what was covered before.
export const IDLE_STOP_M = 30;
export const IDLE_STOP_MS = 30 * 60_000;

/** The height a phone reports wobbles by a few metres, so a climb counts only once it is more than this. */
const CLIMB_STEP_M = 3;

/**
 * Metres climbed along the route: every rise added up, the descents left out. Null when the
 * phone gave no heights. Small ups and downs are noise in the reading, so the height has to
 * move by a few metres before it counts.
 */
export function elevationGain(points: RunPoint[]): number | null {
  let gain = 0;
  let base: number | null = null;
  let seg = -1;
  let seen = false;
  for (const p of points) {
    if (p.alt == null) continue;
    seen = true;
    // After a pause the climb starts again from where the user now is.
    if (base === null || p.seg !== seg) {
      base = p.alt;
      seg = p.seg;
      continue;
    }
    const change = p.alt - base;
    if (change >= CLIMB_STEP_M) gain += change;
    if (Math.abs(change) >= CLIMB_STEP_M) base = p.alt;
  }
  return seen ? Math.round(gain) : null;
}

/** A single GPS step jitters, so the top speed is taken over stretches at least this long. */
const TOP_SPEED_WINDOW_MS = 5000;

/**
 * The fastest the user went, in km/h with one decimal: the best average over any stretch of
 * at least five seconds, never across a pause. Null until there is such a stretch.
 */
export function topSpeedKmh(points: RunPoint[]): number | null {
  let best: number | null = null;
  let start = 0;
  let metres = 0;
  for (let i = 1; i < points.length; i++) {
    // A pause starts a new stretch.
    if (points[i].seg !== points[i - 1].seg) {
      start = i;
      metres = 0;
      continue;
    }
    metres += distanceBetween(points[i - 1], points[i]);
    // Drop points off the front while the stretch would still be long enough without them.
    while (start < i - 1 && points[i].t - points[start + 1].t >= TOP_SPEED_WINDOW_MS) {
      metres -= distanceBetween(points[start], points[start + 1]);
      start++;
    }
    const ms = points[i].t - points[start].t;
    if (ms < TOP_SPEED_WINDOW_MS) continue;
    const kmh = (metres / 1000) / (ms / 3_600_000);
    if (best === null || kmh > best) best = kmh;
  }
  return best === null ? null : Math.round(best * 10) / 10;
}

/**
 * The highest point of the route above sea level, in whole metres. One odd height on its own
 * is a bad reading, so each height is checked against its neighbours (the middle of three).
 * Null when the phone gave no heights.
 */
export function highestPointM(points: RunPoint[]): number | null {
  const alts = points.filter(p => p.alt != null);
  if (!alts.length) return null;
  let best = -Infinity;
  for (let i = 0; i < alts.length; i++) {
    const near = [alts[i - 1], alts[i], alts[i + 1]].filter(p => p && p.seg === alts[i].seg).map(p => p!.alt!);
    const middle = near.length === 3 ? near.sort((a, b) => a - b)[1] : Math.min(...near);
    if (middle > best) best = middle;
  }
  return Math.round(best);
}

/** The compass direction from one point to the next, in degrees: 0 is north, 90 east. */
export function bearing(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** The length of a route, stretch by stretch, without the gaps between pauses. */
export function routeLength(points: RunPoint[]): number {
  let metres = 0;
  for (let i = 1; i < points.length; i++) if (points[i].seg === points[i - 1].seg) metres += distanceBetween(points[i - 1], points[i]);
  return metres;
}

const two = (n: number) => String(n).padStart(2, '0');

/** "07:42", or "1:07:42" from an hour on: the running clock. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}

/** "47m 13s" or "2h 29m 37s": the time on the picture. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m ${two(s % 60)}s` : `${m}m ${two(s % 60)}s`;
}

export const formatKm = (metres: number) => (metres / 1000).toFixed(2);

/** Minutes and seconds for one kilometre, "06:12". Null until there is enough distance to tell. */
export function formatPace(metres: number, seconds: number): string | null {
  if (metres < 20 || seconds <= 0) return null;
  const perKm = Math.round(seconds / (metres / 1000));
  // A slow walk, or one where weak GPS missed some of the ground, can be well over half an
  // hour a kilometre and is still a pace. Only past what "mm:ss" can show is it not one.
  if (perKm >= 100 * 60) return null;
  return `${two(Math.floor(perKm / 60))}:${two(perKm % 60)}`;
}

/** Average speed in km/h, "18.4". Null until there is enough distance to tell. */
export function formatSpeed(metres: number, seconds: number): string | null {
  if (metres < 20 || seconds <= 0) return null;
  return (metres / 1000 / (seconds / 3600)).toFixed(1);
}

/** How fast, the way each kind is read: minutes per km on foot, km/h on a bike. */
export function paceOf(kind: RunKind, metres: number, seconds: number): { label: string; value: string | null; unit: string } {
  return KINDS[kind].speed
    ? { label: 'Speed', value: formatSpeed(metres, seconds), unit: 'km/h' }
    : { label: 'Pace', value: formatPace(metres, seconds), unit: '/km' };
}

/** "06:12 /km" or "18.4 km/h". Null until there is enough to tell. */
export function paceText(kind: RunKind, metres: number, seconds: number): string | null {
  const p = paceOf(kind, metres, seconds);
  return p.value ? `${p.value} ${p.unit}` : null;
}

// Moving your own weight costs about 1 kcal per kg per km when running and about
// 0.75 when walking. An estimate, like the other activity numbers.
const WALKING_BELOW_KMH = 6.5;

// A bike costs far less per km, so a ride is worked out from its average speed instead, with
// METs from the Compendium of Physical Activities (kcal = MET × kg × hours), like the typed-in activities.
const RIDE_MET: [belowKmh: number, met: number][] = [
  [16, 4],
  [19, 6.8],
  [22.5, 8],
  [25.5, 10],
  [30.5, 12],
  [Infinity, 15.8],
];

export function runCalories(metres: number, seconds: number, weightKg: number, kind: RunKind = 'run'): number {
  if (seconds <= 0) return 0;
  const kmh = metres / 1000 / (seconds / 3600);
  if (kind === 'ride') {
    const met = RIDE_MET.find(([below]) => kmh < below)![1];
    return Math.round(met * weightKg * (seconds / 3600));
  }
  // A run taken at walking speed burns what a walk does.
  const walking = kind === 'walk' || kmh < WALKING_BELOW_KMH;
  return Math.round((walking ? 0.75 : 1) * weightKg * (metres / 1000));
}

/** "Morning run", "Evening walk" or "Afternoon ride", by the hour it started. */
export function defaultRunTitle(startedAt: Date, kind: RunKind = 'run'): string {
  const h = startedAt.getHours();
  return `${h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night'} ${KINDS[kind].noun}`;
}

/**
 * The route fitted into a box of `width` × `height`, keeping its shape: one list of
 * points per stretch between pauses, north at the top.
 */
export function fitRoute(points: RunPoint[], width: number, height: number, padding: number) {
  if (!points.length) return { lines: [] as { x: number; y: number }[][], length: 0 };
  // Near one place, a degree of longitude is shorter than one of latitude by cos(latitude).
  const k = Math.cos(rad(points[0].lat));
  const xs = points.map(p => p.lng * k);
  const ys = points.map(p => -p.lat);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const w = width - padding * 2;
  const h = height - padding * 2;
  const scale = Math.min(spanX ? w / spanX : Infinity, spanY ? h / spanY : Infinity);
  const s = Number.isFinite(scale) ? scale : 0;
  const offX = padding + (w - spanX * s) / 2;
  const offY = padding + (h - spanY * s) / 2;

  const lines: { x: number; y: number }[][] = [];
  let length = 0;
  points.forEach((p, i) => {
    const at = { x: offX + (xs[i] - minX) * s, y: offY + (ys[i] - minY) * s };
    if (i === 0 || points[i - 1].seg !== p.seg) lines.push([at]);
    else {
      const line = lines[lines.length - 1];
      const prev = line[line.length - 1];
      length += Math.hypot(at.x - prev.x, at.y - prev.y);
      line.push(at);
    }
  });
  return { lines, length };
}
