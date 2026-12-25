// A day's report as data: everything the report template needs, and nothing else. This is
// what is kept when a report is shared; the picture and the PDF are drawn from it on demand.

import { ReportActivity, ReportInsights } from './reportInsights';
import { NutrientKey, Totals } from './totals';

export interface ReportSnapshot {
  date: string;
  firstName: string | null;
  totals: Totals;
  targets: Record<NutrientKey, number | null> | null;
  remaining: Record<NutrientKey, number | null> | null;
  water: { totalMl: number; goalMl: number; goalMet: boolean };
  exercise: { burnedKcal: number; minutes: number; steps: number };
  streak: number;
  /** One entry per meal of the day that has something logged, in the order of the day. */
  meals: { mealType: string; caloriesKcal: number; foods: string[] }[];
  /** What the user did that day, one entry per activity. Missing on reports stored before this existed. */
  activities?: ReportActivity[];
  /** Runs and walks tracked with the app, with the shape of the path. */
  runs?: ReportRun[];
  insights: ReportInsights;
}

/** A tracked run or walk as the report shows it. */
export interface ReportRun {
  /** The run itself, for the app to open it. Only on the owner's own report, never on a stored or shared one. */
  id?: string;
  kind: 'run' | 'walk' | 'ride';
  title: string;
  distanceM: number;
  durationS: number;
  caloriesKcal: number;
  /** Steps the phone counted on it, and metres climbed. Missing when the phone could not tell. */
  steps?: number | null;
  elevationGainM?: number | null;
  /** Top speed in km/h and the highest point in metres, when measured. */
  maxSpeedKmh?: number | null;
  maxElevationM?: number | null;
  /**
   * The path, fitted into a 100 x 100 box with north at the top: one list of [x, y] per
   * stretch between pauses. Only the shape is kept, never where on the map it was, so a
   * shared report does not give away where its owner lives or runs.
   */
  path: [number, number][][];
}

/** Minutes and seconds for one kilometre, "12:30", as the app shows it. Null when there is too little to tell. */
export function runPace(distanceM: number, durationS: number): string | null {
  if (distanceM < 20 || durationS <= 0) return null;
  const perKm = Math.round(durationS / (distanceM / 1000));
  if (perKm >= 100 * 60) return null;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(perKm / 60))}:${two(perKm % 60)}`;
}
