// The activity part of a report: what the user did, added up per activity, and the shape of
// the paths of runs and walks tracked with the app.

import type { RoutePoint } from '../db/schema';
import { ReportActivity } from './reportInsights';
import { ReportRun } from './reportSnapshot';
import { runKindOf } from './runKinds';

/** The app's names for its activity keys. Anything else is the user's own words and is shown as typed. */
const LABELS: Record<string, string> = {
  walking: 'Walking',
  running: 'Running',
  cycling: 'Cycling',
  swimming: 'Swimming',
  badminton: 'Badminton',
  cricket: 'Cricket',
  football: 'Football',
  tennis: 'Tennis',
  table_tennis: 'Table tennis',
  basketball: 'Basketball',
  volleyball: 'Volleyball',
  kabaddi: 'Kabaddi',
  gym: 'Gym',
  hiit: 'HIIT',
  yoga: 'Yoga',
  dancing: 'Dancing',
  skipping: 'Skipping rope',
  hiking: 'Hiking',
  stairs: 'Climbing stairs',
  housework: 'Housework',
  other: 'Workout',
};

/** Step counts and typed-in calorie numbers are not something the user "did" by name. */
const NOT_ACTIVITIES = new Set(['steps', 'steps_auto', 'manual']);

const MAX_PATH_POINTS = 160;
const BOX = 100;

interface LoggedActivity {
  id: string;
  activity: string;
  durationMin: number | null;
  caloriesKcal: number;
}

interface TrackedRun {
  id: string;
  exerciseLogId: string;
  title: string;
  distanceM: number;
  durationS: number;
  caloriesKcal: number;
  activity: string;
  route: RoutePoint[];
  steps: number | null;
  elevationGainM: number | null;
  maxSpeedKmh: number | null;
  maxElevationM: number | null;
}

/** One entry per activity, the one that took the most time first. */
export function summariseActivities(logs: LoggedActivity[], runs: Pick<TrackedRun, 'exerciseLogId' | 'distanceM'>[]): ReportActivity[] {
  const distance = new Map(runs.map(r => [r.exerciseLogId, r.distanceM]));
  const byKey = new Map<string, ReportActivity>();
  for (const log of logs) {
    if (NOT_ACTIVITIES.has(log.activity)) continue;
    const entry = byKey.get(log.activity) ?? { key: log.activity, label: LABELS[log.activity] ?? log.activity, minutes: 0, caloriesKcal: 0, distanceM: 0 };
    entry.minutes += log.durationMin ?? 0;
    entry.caloriesKcal = Math.round((entry.caloriesKcal + log.caloriesKcal) * 10) / 10;
    entry.distanceM += distance.get(log.id) ?? 0;
    byKey.set(log.activity, entry);
  }
  return [...byKey.values()].sort((a, b) => b.minutes - a.minutes || b.caloriesKcal - a.caloriesKcal);
}

/**
 * The route as a shape only: fitted into a 100 x 100 box, north at the top, thinned to a
 * couple of hundred points. The coordinates themselves are left behind.
 */
export function routeShape(route: RoutePoint[]): [number, number][][] {
  if (route.length < 2) return [];
  const every = Math.ceil(route.length / MAX_PATH_POINTS);
  // The last point of each stretch is kept, so the line ends where the run did.
  const points = route.filter((p, i) => i % every === 0 || i === route.length - 1 || route[i + 1].seg !== p.seg);

  // Near one place, a degree of longitude is shorter than one of latitude by cos(latitude).
  const k = Math.cos((points[0].lat * Math.PI) / 180);
  const xs = points.map(p => p.lng * k);
  const ys = points.map(p => -p.lat);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const span = Math.max(spanX, spanY);
  if (span === 0) return [];
  const scale = BOX / span;
  const offX = (BOX - spanX * scale) / 2;
  const offY = (BOX - spanY * scale) / 2;

  const lines: [number, number][][] = [];
  points.forEach((p, i) => {
    const at: [number, number] = [Math.round((offX + (xs[i] - minX) * scale) * 10) / 10, Math.round((offY + (ys[i] - minY) * scale) * 10) / 10];
    if (i === 0 || points[i - 1].seg !== p.seg) lines.push([at]);
    else lines[lines.length - 1].push(at);
  });
  return lines.filter(line => line.length > 1);
}

/** `withIds` is for the owner's own report in the app; a report that is kept or shared leaves them out. */
export function summariseRuns(runs: TrackedRun[], withIds = false): ReportRun[] {
  return runs.map(run => ({
    ...(withIds ? { id: run.id } : {}),
    kind: runKindOf(run.activity),
    title: run.title,
    distanceM: run.distanceM,
    durationS: run.durationS,
    caloriesKcal: run.caloriesKcal,
    steps: run.steps,
    elevationGainM: run.elevationGainM,
    maxSpeedKmh: run.maxSpeedKmh,
    maxElevationM: run.maxElevationM,
    path: routeShape(run.route),
  }));
}
