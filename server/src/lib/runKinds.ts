// What a tracked route was: a run, a walk or a bike ride. It is kept as the activity of the
// exercise log the run is tied to, so there is no column of its own.

import { type ReportRun, runPace } from './reportSnapshot';

export const RUN_KINDS = ['run', 'walk', 'ride'] as const;
export type RunKind = (typeof RUN_KINDS)[number];

/** The exercise log activity each kind is saved as. */
export const RUN_ACTIVITY: Record<RunKind, string> = { run: 'running', walk: 'walking', ride: 'cycling' };

/** The kind a run's exercise log says it was; a run for anything else. */
export function runKindOf(activity: string | null | undefined): RunKind {
  return RUN_KINDS.find(k => RUN_ACTIVITY[k] === activity) ?? 'run';
}

/** Runs and rides also show their top speed and highest point; a walk does not. */
export const showsPeaks = (kind: RunKind) => kind !== 'walk';

/** What the phone measured besides distance and time, in a few words each. Missing numbers are left out. */
export function runExtras(run: Pick<ReportRun, 'kind' | 'steps' | 'elevationGainM' | 'maxSpeedKmh' | 'maxElevationM'>): string[] {
  const num = (n: number) => Math.round(n).toLocaleString('en-IN');
  return [
    run.kind !== 'ride' && run.steps ? `${num(run.steps)} steps` : null,
    run.elevationGainM ? `${num(run.elevationGainM)} m climbed` : null,
    showsPeaks(run.kind) && run.maxSpeedKmh != null ? `max ${run.maxSpeedKmh.toFixed(1)} km/h` : null,
    showsPeaks(run.kind) && run.maxElevationM != null ? `highest ${num(run.maxElevationM)} m` : null,
  ].filter((s): s is string => s !== null);
}

/** "06:12 /km" on foot, "18.4 km/h" on a bike. Null until there is enough to tell. */
export function runPaceText(kind: RunKind, distanceM: number, durationS: number): string | null {
  if (kind === 'ride') return distanceM < 20 || durationS <= 0 ? null : `${(distanceM / 1000 / (durationS / 3600)).toFixed(1)} km/h`;
  const pace = runPace(distanceM, durationS);
  return pace && `${pace} /km`;
}
