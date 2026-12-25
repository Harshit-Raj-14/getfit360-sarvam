// What the daily report says about a day: what went well, what did not, and what to do
// next. Plain rules and arithmetic on the day's own numbers, no AI. Tune the numbers and
// the wording here; nothing else hard-codes them.

import { caloriesOnTarget, proteinMet } from './goalRules';
import { GoalType } from './nutrition';
import { NutrientKey, Totals } from './totals';

export const REPORT_RULES = {
  /** At most this many lines in each of the three lists, so the report stays one page. */
  maxPerSection: 3,
  /** Wins get one more line, so an activity is always mentioned even on a day when every goal was hit. */
  maxGood: 4,
  /** Steps that count as a good day of walking. */
  goodSteps: 8000,
  /** Below this many steps, with no activity logged, a walk is suggested. */
  lowSteps: 3000,
  glassMl: 250,
  /** Fibre under this share of the target is called low. */
  fiberLowShare: 0.7,
  /** Sodium is called high above this share of the limit. */
  sodiumHighShare: 1.1,
} as const;

export type InsightKind = 'calories' | 'protein' | 'water' | 'sugar' | 'fiber' | 'sodium' | 'activity' | 'streak' | 'logging' | 'fasting';
/** `fasting`: a full or nirjala fast, a day with no food that is not judged on calories or protein. */
export type ReportStatus = 'met' | 'missed' | 'in_progress' | 'empty' | 'no_goal' | 'fasting';

type FastKind = 'full' | 'nirjala' | 'vrat' | 'intermittent';
const FAST_NAMES: Record<FastKind, string> = {
  full: 'a full-day fast',
  nirjala: 'a nirjala fast',
  vrat: 'a vrat',
  intermittent: 'a timed fast',
};

export interface Insight {
  kind: InsightKind;
  text: string;
}

/** One activity of the day, added up: two games of badminton are one entry. */
export interface ReportActivity {
  /** The app's activity key ("cycling", "running"), or the user's own words. */
  key: string;
  label: string;
  minutes: number;
  caloriesKcal: number;
  /** Metres covered, for runs and walks tracked with the app; 0 otherwise. */
  distanceM: number;
}

export interface ReportInsights {
  status: ReportStatus;
  headline: string;
  /** Of calories, protein and water: how many were reached, out of how many that have a target. */
  goalsHit: number;
  goalsTotal: number;
  good: Insight[];
  bad: Insight[];
  tips: Insight[];
  motivation: string;
}

export interface InsightInput {
  date: string;
  /** False while the day is still going: what is missing is then "still to go", not a miss. */
  dayOver: boolean;
  firstName: string | null;
  goalType: GoalType | null;
  dietPreference: string | null;
  mealsLogged: number;
  totals: Totals;
  targets: { [K in NutrientKey]?: number | null } | null;
  byMealType: { mealType: string; totals: Totals }[];
  water: { totalMl: number; goalMl: number; goalMet: boolean };
  exercise: { burnedKcal: number; minutes: number; steps: number };
  /** What the user did that day, one entry per activity. Steps are not an activity. */
  activities: ReportActivity[];
  streak: number;
  /** The day's fast, if it was one, and how long a timed one lasted. */
  fast?: { kind: FastKind; hours: number | null; targetHours?: number | null } | null;
}

const num = (n: number) => Math.round(n).toLocaleString('en-IN');
const litres = (ml: number) => (Math.round(ml / 100) / 10).toFixed(1);

const MEAL_NAMES: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };

/** "a 3.2 km run", "45 min of cycling", or just the name when no time was given. */
function activityPhrase(a: ReportActivity): string {
  if (a.distanceM > 0) return `a ${(a.distanceM / 1000).toFixed(1)} km ${a.key === 'walking' ? 'walk' : a.key === 'cycling' ? 'ride' : 'run'}`;
  const name = a.label.toLowerCase();
  return a.minutes > 0 ? `${num(a.minutes)} min of ${name}` : name;
}

/** The day's activities in a few words, or null when there were none. */
function describeActivities(activities: ReportActivity[]): string | null {
  if (activities.length === 0) return null;
  const [first, second, ...rest] = activities.map(activityPhrase);
  if (!second) return first;
  return rest.length ? `${first}, ${second} and ${rest.length} more` : `${first} and ${second}`;
}

/** Everyday protein foods that fit the way the user eats. */
function proteinFoods(diet: string | null): string {
  if (diet === 'vegan') return 'tofu, soya chunks, chana or a bowl of dal';
  if (diet === 'vegetarian') return 'paneer, curd, sprouts or a bowl of dal';
  if (diet === 'non_vegetarian') return 'eggs, chicken, fish or a bowl of dal';
  return 'eggs, paneer, curd or a bowl of dal';
}

export function buildInsights(input: InsightInput): ReportInsights {
  const { totals, targets, water, exercise, dayOver } = input;
  const good: Insight[] = [];
  const bad: Insight[] = [];
  const tips: Insight[] = [];
  const who = input.firstName ? `, ${input.firstName}` : '';
  const when = dayOver ? 'tomorrow' : 'today';
  const fast = input.fast ?? null;
  // A full or nirjala fast is a day without food, not judged against the targets. Once a meal
  // is logged the fast was given up, and the day is judged like any other.
  const noFood = (fast?.kind === 'full' || fast?.kind === 'nirjala') && input.mealsLogged === 0;
  const logged = input.mealsLogged > 0;

  // Burned calories are added back to the budget, so the day is judged on food minus exercise.
  const net = totals.caloriesKcal - exercise.burnedKcal;
  const calorieTarget = targets?.caloriesKcal ?? 0;
  const proteinTarget = targets?.proteinG ?? 0;
  const caloriesOk = logged && calorieTarget > 0 && caloriesOnTarget(net, calorieTarget);
  const proteinOk = logged && proteinTarget > 0 && proteinMet(totals.proteinG, proteinTarget);
  const calorieGap = Math.round(net - calorieTarget);
  const proteinGap = Math.round(proteinTarget - totals.proteinG);

  // Lines are added in order of importance; each list is cut to its first few at the end.
  if (fast) {
    const hours = fast.kind === 'intermittent' && fast.hours !== null ? ` for ${fast.hours} h` : '';
    good.push({ kind: 'fasting', text: `You kept ${FAST_NAMES[fast.kind]}${hours}` });
  }

  if (logged && calorieTarget > 0) {
    if (caloriesOk) {
      good.push({
        kind: 'calories',
        text: `Calories on target: ${num(net)} of ${num(calorieTarget)} kcal${exercise.burnedKcal > 0 ? ' after exercise' : ''}`,
      });
    } else if (calorieGap > 0) {
      bad.push({ kind: 'calories', text: `${num(calorieGap)} kcal over your ${num(calorieTarget)} kcal target` });
      const biggest = [...input.byMealType].sort((a, b) => b.totals.caloriesKcal - a.totals.caloriesKcal)[0];
      const where =
        biggest && biggest.totals.caloriesKcal > 0
          ? ` ${MEAL_NAMES[biggest.mealType] ?? 'One meal'} was the biggest at ${num(biggest.totals.caloriesKcal)} kcal, so start there.`
          : '';
      tips.push({
        kind: 'calories',
        text: dayOver ? `Trim about ${num(calorieGap)} kcal tomorrow.${where}` : `Keep the rest of today light.${where}`,
      });
    } else if (!dayOver) {
      tips.push({ kind: 'calories', text: `${num(-calorieGap)} kcal still to eat today.` });
    } else {
      bad.push({ kind: 'calories', text: `${num(-calorieGap)} kcal under your ${num(calorieTarget)} kcal target` });
      tips.push({
        kind: 'calories',
        text:
          input.goalType === 'gain' || input.goalType === 'bulk'
            ? `You need the full ${num(calorieTarget)} kcal to ${input.goalType === 'bulk' ? 'build muscle' : 'gain'}. Add a snack of about ${num(-calorieGap)} kcal tomorrow.`
            : input.goalType === 'lose'
              ? `Eating too little is hard to keep up. Aim for about ${num(calorieTarget)} kcal tomorrow.`
              : `Aim for about ${num(calorieTarget)} kcal tomorrow, around ${num(-calorieGap)} more than today.`,
      });
    }
  }

  if (logged && proteinTarget > 0) {
    if (proteinOk) {
      good.push({ kind: 'protein', text: `Protein goal hit: ${num(totals.proteinG)} of ${num(proteinTarget)} g` });
    } else {
      if (dayOver) bad.push({ kind: 'protein', text: `Protein ${num(proteinGap)} g short: ${num(totals.proteinG)} of ${num(proteinTarget)} g` });
      tips.push({
        kind: 'protein',
        text: dayOver
          ? `Add ${num(proteinGap)} g of protein tomorrow with ${proteinFoods(input.dietPreference)}.`
          : `${num(proteinGap)} g of protein still to go today. Try ${proteinFoods(input.dietPreference)}.`,
      });
    }
  }

  // Anything the user did is a win, whatever the rest of the day looked like.
  const moved = describeActivities(input.activities);
  const active = moved !== null || exercise.steps >= REPORT_RULES.goodSteps || exercise.burnedKcal > 0;
  if (moved) {
    good.push({ kind: 'activity', text: `Active day: ${moved}${exercise.burnedKcal > 0 ? `, ${num(exercise.burnedKcal)} kcal burned` : ''}` });
  } else if (exercise.steps >= REPORT_RULES.goodSteps) {
    good.push({
      kind: 'activity',
      text: `${num(exercise.steps)} steps walked${exercise.burnedKcal > 0 ? ` and ${num(exercise.burnedKcal)} kcal burned` : ''}`,
    });
  } else if (exercise.burnedKcal > 0) {
    good.push({
      kind: 'activity',
      text: `Burned ${num(exercise.burnedKcal)} kcal${exercise.minutes > 0 ? ` in ${num(exercise.minutes)} min of activity` : ''}`,
    });
  }

  // A nirjala fast is without water too, so the water goal is not counted while it is kept.
  const waterTracked = water.goalMl > 0 && !(noFood && fast?.kind === 'nirjala');
  if (waterTracked) {
    if (water.goalMet) {
      good.push({ kind: 'water', text: `Water goal hit: ${litres(water.totalMl)} of ${litres(water.goalMl)} L` });
    } else {
      const gapMl = water.goalMl - water.totalMl;
      const count = Math.ceil(gapMl / REPORT_RULES.glassMl);
      const glasses = `${count} more ${count === 1 ? 'glass' : 'glasses'}`;
      if (dayOver) bad.push({ kind: 'water', text: `Water ${litres(gapMl)} L short: ${litres(water.totalMl)} of ${litres(water.goalMl)} L` });
      tips.push({
        kind: 'water',
        text: dayOver
          ? `Drink ${glasses} of water tomorrow to reach ${litres(water.goalMl)} L.`
          : `${glasses} of water today reaches your ${litres(water.goalMl)} L goal.`,
      });
    }
  }

  if (moved && exercise.steps >= REPORT_RULES.goodSteps) good.push({ kind: 'activity', text: `${num(exercise.steps)} steps walked` });

  const sugarLimit = targets?.sugarG ?? 0;
  const sodiumLimit = targets?.sodiumMg ?? 0;
  const fiberTarget = targets?.fiberG ?? 0;
  if (logged && sugarLimit > 0 && totals.sugarG > sugarLimit) {
    bad.push({ kind: 'sugar', text: `Sugar ${num(totals.sugarG - sugarLimit)} g over your ${num(sugarLimit)} g limit` });
    tips.push({ kind: 'sugar', text: `Swap one sweet drink or dessert ${when} to stay under ${num(sugarLimit)} g of sugar.` });
  }
  if (logged && sodiumLimit > 0 && totals.sodiumMg > sodiumLimit * REPORT_RULES.sodiumHighShare) {
    bad.push({ kind: 'sodium', text: `Salt was high: ${num(totals.sodiumMg)} mg of sodium against a ${num(sodiumLimit)} mg limit` });
    tips.push({ kind: 'sodium', text: `Go easy on packaged snacks, pickles and papad ${when}.` });
  }
  if (logged && fiberTarget > 0) {
    if (totals.fiberG >= fiberTarget) {
      good.push({ kind: 'fiber', text: `Fibre goal hit: ${num(totals.fiberG)} of ${num(fiberTarget)} g` });
    } else if (dayOver && totals.fiberG < fiberTarget * REPORT_RULES.fiberLowShare) {
      bad.push({ kind: 'fiber', text: `Fibre was low: ${num(totals.fiberG)} of ${num(fiberTarget)} g` });
      tips.push({ kind: 'fiber', text: 'Add a fruit, a salad or an extra serving of dal or vegetables tomorrow.' });
    }
  }

  if (input.streak >= 3) good.push({ kind: 'streak', text: `${input.streak}-day logging streak` });
  if (logged && dayOver && sugarLimit > 0 && totals.sugarG <= sugarLimit) {
    good.push({ kind: 'sugar', text: `Sugar within your ${num(sugarLimit)} g limit` });
  }

  if (!logged && !noFood) {
    if (dayOver) bad.push({ kind: 'logging', text: 'No meals were logged' });
    tips.unshift({ kind: 'logging', text: `Log your first meal ${dayOver ? 'tomorrow morning' : 'now'}. It takes under a minute.` });
  }
  if (dayOver && !active && exercise.steps < REPORT_RULES.lowSteps) {
    tips.push({ kind: 'activity', text: 'A 20-minute walk tomorrow is an easy win.' });
  }

  const goals = [...(logged && calorieTarget > 0 ? [caloriesOk] : []), ...(logged && proteinTarget > 0 ? [proteinOk] : []), ...(waterTracked ? [water.goalMet] : [])];
  const goalsHit = goals.filter(Boolean).length;

  const status: ReportStatus = noFood ? 'fasting' : !logged ? 'empty' : calorieTarget <= 0 ? 'no_goal' : caloriesOk && proteinOk ? 'met' : dayOver ? 'missed' : 'in_progress';

  if (tips.length === 0 && status === 'met') {
    tips.push({ kind: 'logging', text: 'Repeat today tomorrow: the same meals and portions work for you.' });
  }

  let headline: string;
  if (status === 'fasting') headline = fast?.kind === 'nirjala' ? 'A nirjala fast: no food and no water.' : 'A fasting day: no food.';
  else if (status === 'empty') headline = dayOver ? 'Nothing was logged on this day.' : 'Nothing logged yet today.';
  else if (status === 'no_goal') headline = 'Here is what you logged.';
  else if (status === 'met') headline = `Goal reached${who}! Calories and protein are both on target.`;
  else if (!caloriesOk && calorieGap > 0) headline = `You went ${num(calorieGap)} kcal over your calorie target.`;
  else if (status === 'in_progress') headline = caloriesOk ? `${num(proteinGap)} g of protein to go today.` : `${num(-calorieGap)} kcal left to eat today.`;
  else if (!caloriesOk) headline = `You finished ${num(-calorieGap)} kcal under your calorie target.`;
  else headline = `Calories on target, protein ${num(proteinGap)} g short.`;

  // The same day always gets the same line; different days rotate through them.
  const pick = (lines: string[]) => lines[Number(input.date.slice(-2)) % lines.length];
  let motivation: string;
  if (status === 'met') {
    motivation = pick([
      `Brilliant work${who}. Do the same tomorrow and we'll be right here with you.`,
      `That's a goal day${who}. Keep it going tomorrow, we've got your back.`,
    ]);
  } else if (status === 'fasting') {
    motivation = dayOver
      ? `Well kept${who}. Break the fast gently with something light, and plenty of water.`
      : `Stay strong${who}. Rest when you can, and break the fast gently.`;
  } else if (status === 'in_progress') {
    motivation = `The day isn't over${who}. You can still finish strong, and we'll help.`;
  } else if (status === 'empty') {
    motivation = `Tomorrow is a fresh start${who}. Log your first meal and we'll help with the rest.`;
  } else if (status === 'no_goal') {
    motivation = `Set a goal${who} and we'll show you how each day measures up.`;
  } else if (goalsHit >= 2) {
    motivation = `So close${who}. One small change tomorrow and the day is yours. We'll help you get there.`;
  } else {
    motivation = pick([
      `One day doesn't decide it${who}. Tomorrow is a fresh start, you can do it, and we'll help.`,
      `You showed up and logged it${who}. You can do this tomorrow, and we'll help you get there.`,
    ]);
  }

  const cut = <T>(list: T[]) => list.slice(0, REPORT_RULES.maxPerSection);
  return {
    status,
    headline,
    goalsHit,
    goalsTotal: goals.length,
    good: good.slice(0, REPORT_RULES.maxGood),
    bad: cut(bad),
    tips: cut(tips),
    motivation,
  };
}
