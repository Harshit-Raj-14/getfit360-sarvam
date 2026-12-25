import type { Ionicons } from '@expo/vector-icons';
import type { ExerciseIntensity } from '@/api/types';

type Icon = keyof typeof Ionicons.glyphMap;

// Calories burned are estimated with MET values: kcal = MET × weight in kg × hours.
// The METs are rounded from the Compendium of Physical Activities, at an easy, a normal
// and a hard effort. They are estimates; the user can change the number before saving.

export interface Activity {
  /** Stored with the log, so do not rename. */
  key: string;
  label: string;
  icon: Icon;
  /** MET at light, moderate and vigorous effort. */
  met: [number, number, number];
}

export const ACTIVITIES: Activity[] = [
  { key: 'walking', label: 'Walking', icon: 'walk', met: [2.8, 3.5, 5] },
  { key: 'running', label: 'Running', icon: 'speedometer-outline', met: [7, 9.8, 11.8] },
  { key: 'cycling', label: 'Cycling', icon: 'bicycle', met: [4, 6.8, 10] },
  { key: 'swimming', label: 'Swimming', icon: 'water-outline', met: [4.8, 5.8, 9.8] },
  { key: 'badminton', label: 'Badminton', icon: 'tennisball-outline', met: [4.5, 5.5, 7] },
  { key: 'cricket', label: 'Cricket', icon: 'baseball-outline', met: [3.5, 4.8, 6] },
  { key: 'football', label: 'Football', icon: 'football-outline', met: [5, 7, 10] },
  { key: 'tennis', label: 'Tennis', icon: 'tennisball-outline', met: [4.5, 6, 8] },
  { key: 'table_tennis', label: 'Table tennis', icon: 'ellipse-outline', met: [3, 4, 5] },
  { key: 'basketball', label: 'Basketball', icon: 'basketball-outline', met: [4.5, 6.5, 8] },
  { key: 'volleyball', label: 'Volleyball', icon: 'ellipse-outline', met: [3, 4, 6] },
  { key: 'kabaddi', label: 'Kabaddi', icon: 'people-outline', met: [4.5, 6, 8] },
  { key: 'gym', label: 'Gym / weights', icon: 'barbell-outline', met: [3, 3.5, 6] },
  { key: 'hiit', label: 'HIIT / aerobics', icon: 'flash-outline', met: [5, 7.3, 9] },
  { key: 'yoga', label: 'Yoga', icon: 'body-outline', met: [2, 2.5, 4] },
  { key: 'dancing', label: 'Dancing', icon: 'musical-notes-outline', met: [3, 5, 7.3] },
  { key: 'skipping', label: 'Skipping rope', icon: 'infinite-outline', met: [8.8, 11.8, 12.3] },
  { key: 'hiking', label: 'Hiking / trekking', icon: 'trail-sign-outline', met: [4.5, 6, 7.8] },
  { key: 'stairs', label: 'Climbing stairs', icon: 'trending-up', met: [4, 6, 8.8] },
  { key: 'housework', label: 'Housework', icon: 'home-outline', met: [2.3, 3.3, 4] },
  { key: 'other', label: 'Something else', icon: 'fitness-outline', met: [3, 5, 7] },
];

/** Not activities with a MET: a day's step count, and a number the user types. */
export const STEPS_KEY = 'steps';
export const MANUAL_KEY = 'manual';
/** The one entry a day that holds the steps counted by the phone. It is kept up to date by the app, not by hand. */
export const PHONE_STEPS_KEY = 'steps_auto';

export const INTENSITIES: { value: ExerciseIntensity; label: string; hint: string }[] = [
  { value: 'light', label: 'Easy', hint: 'A friendly game or a relaxed pace. You could chat the whole time.' },
  { value: 'moderate', label: 'Regular', hint: 'A normal session. Breathing harder, still able to talk.' },
  { value: 'vigorous', label: 'Intense', hint: 'A hard match or workout. Out of breath and sweating.' },
];

const INTENSITY_INDEX: Record<ExerciseIntensity, number> = { light: 0, moderate: 1, vigorous: 2 };

/** Used until the user has logged a weight. */
export const DEFAULT_WEIGHT_KG = 70;

export function activityCalories(activity: Activity, intensity: ExerciseIntensity, minutes: number, weightKg: number): number {
  return Math.round(activity.met[INTENSITY_INDEX[intensity]] * weightKg * (minutes / 60));
}

/** About 0.04 kcal a step for a 70 kg person; it scales with body weight. */
const KCAL_PER_STEP_PER_KG = 0.04 / 70;

export function stepCalories(steps: number, weightKg: number): number {
  return Math.round(steps * weightKg * KCAL_PER_STEP_PER_KG);
}

/**
 * What to call a logged activity. A key the app knows gets its label; anything else is the
 * user's own words (a sport that is not on the list, or what a typed-in number was for).
 */
export const activityLabel = (key: string): string =>
  key === STEPS_KEY || key === PHONE_STEPS_KEY
    ? 'Steps'
    : key === MANUAL_KEY
      ? 'Calories burned'
      : (ACTIVITIES.find(a => a.key === key)?.label ?? key);

/** The longest name a user can give an activity. */
export const MAX_TITLE = 60;

/** What one entry is shown as: the name the user gave it, or else what the activity is called. */
export const logName = (log: { activity: string; title?: string | null }): string => log.title?.trim() || activityLabel(log.activity);

export const activityIcon = (key: string): Icon =>
  key === STEPS_KEY || key === PHONE_STEPS_KEY ? 'footsteps-outline' : key === MANUAL_KEY ? 'flame-outline' : (ACTIVITIES.find(a => a.key === key)?.icon ?? 'fitness-outline');

/**
 * "45 min · Intense", "6,000 steps", or nothing for a typed number. An entry with a name of
 * its own says what it was first: "Walking · 45 min · Easy".
 */
export function describeLog(log: {
  activity?: string;
  title?: string | null;
  durationMin: number | null;
  steps: number | null;
  intensity: ExerciseIntensity | null;
}): string {
  const parts: string[] = [];
  if (log.title?.trim() && log.activity && log.activity !== STEPS_KEY && log.activity !== MANUAL_KEY) parts.push(activityLabel(log.activity));
  if (log.steps) parts.push(`${log.steps.toLocaleString('en-US')} steps`);
  if (log.durationMin) parts.push(formatMinutes(log.durationMin));
  if (log.intensity) parts.push(INTENSITIES.find(i => i.value === log.intensity)!.label);
  return parts.join(' · ');
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
