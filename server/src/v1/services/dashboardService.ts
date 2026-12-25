import { sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { exerciseLogs, fasts, mealLogItems, mealLogs, nutritionGoals, userSettings, waterLogs } from '../../db/schema';
import { addDays, todayIn } from '../../lib/dates';
import { NutrientKey, remaining, sumTotals, Totals } from '../../lib/totals';
import { type FastKind, fastHours } from './fastService';
import { listMealsForDay } from './mealService';
import { waterGoalMl } from './settingsService';
import { userTimezone } from './weightService';

export const TREND_METRICS = {
  calories: 'caloriesKcal',
  protein: 'proteinG',
  carbs: 'carbsG',
  fat: 'fatG',
  sugar: 'sugarG',
  fiber: 'fiberG',
  sodium: 'sodiumMg',
} as const satisfies Record<string, NutrientKey>;
export type TrendMetric = keyof typeof TREND_METRICS;

export const TREND_RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
export type TrendRange = keyof typeof TREND_RANGES;

const MAX_STREAK_DAYS = 3650;
const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const;

/**
 * Whole-number percentages that always add up to 100: round each share down, then give the
 * points left over to the shares that lost the most in rounding. All zeros give all zeros.
 */
export function wholePercents(values: number[]): number[] {
  const all = values.reduce((s, v) => s + v, 0);
  if (!(all > 0)) return values.map(() => 0);
  const exact = values.map(v => (v / all) * 100);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((s, v) => s + v, 0);
  const byLoss = exact.map((v, i) => i).sort((a, b) => exact[b] - out[b] - (exact[a] - out[a]));
  for (const i of byLoss) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

/** Share of the day's calories coming from each macro (for a pie chart). */
function macroSplit(totals: Totals) {
  const kcal = { protein: totals.proteinG * 4, carbs: totals.carbsG * 4, fat: totals.fatG * 9 };
  const [p, c, f] = wholePercents([kcal.protein, kcal.carbs, kcal.fat]);
  return {
    protein: { grams: totals.proteinG, kcal: Math.round(kcal.protein), percent: p },
    carbs: { grams: totals.carbsG, kcal: Math.round(kcal.carbs), percent: c },
    fat: { grams: totals.fatG, kcal: Math.round(kcal.fat), percent: f },
  };
}

interface Targets {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number | null;
  fiberG: number | null;
  sodiumMg: number | null;
}

/** As a value inside a larger statement: the targets of the goal in force on a day, or null if there was none. */
const targetsOn = (userId: string, date: string) => sql`(
  select row_to_json(g) from (
    select
      ${nutritionGoals.caloriesKcal} as "caloriesKcal",
      ${nutritionGoals.proteinG} as "proteinG",
      ${nutritionGoals.carbsG} as "carbsG",
      ${nutritionGoals.fatG} as "fatG",
      ${nutritionGoals.sugarG} as "sugarG",
      ${nutritionGoals.fiberG} as "fiberG",
      ${nutritionGoals.sodiumMg} as "sodiumMg"
    from ${nutritionGoals}
    where ${nutritionGoals.userId} = ${userId}
      and ${nutritionGoals.effectiveFrom} <= ${date}
      and (${nutritionGoals.effectiveTo} is null or ${nutritionGoals.effectiveTo} >= ${date})
    order by ${nutritionGoals.effectiveFrom} desc
    limit 1
  ) g
)`;

/**
 * The streak as of `day`: consecutive days with at least one meal or a fast, ending on it. Today
 * does not break the streak until it is over; an older day that was not logged had none. And the
 * longest such run there has ever been, the current one included. `loggedDays` are the days with
 * a meal or a fast, newest first.
 */
function streaks(loggedDays: string[], day: string, today: string): { current: number; longest: number } {
  const logged = new Set(loggedDays);
  let cursor: string | null = logged.has(day) ? day : day === today ? addDays(today, -1) : null;
  let streak = 0;
  while (cursor !== null && logged.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  // The days come newest first, so a run lasts for as long as each is the day before the last.
  let longest = 0;
  let run = 0;
  let previous: string | null = null;
  for (const logDate of loggedDays) {
    run = previous !== null && addDays(previous, -1) === logDate ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = logDate;
  }
  return { current: streak, longest };
}

interface DayFacts {
  targets: Targets | null;
  logged_days: string[];
  water_ml: number;
  water_goal_ml: number | null;
  exercise: { burnedKcal: number; minutes: number; steps: number };
  fast: FastRead | null;
  active_fast: FastRead | null;
}

interface FastRead {
  id: string;
  kind: FastKind;
  fastDate: string;
  startedAt: string | null;
  endedAt: string | null;
  targetHours: number | null;
}

/** A fast as the app gets it, read as JSON. */
const presentFast = (f: FastRead | null) =>
  f && { ...f, running: f.startedAt !== null && f.endedAt === null, hours: fastHours(f) };

/** A fast row as JSON, for the statement below. */
const fastJson = sql`json_build_object(
  'id', ${fasts.id}, 'kind', ${fasts.kind}, 'fastDate', ${fasts.fastDate}, 'startedAt', ${fasts.startedAt},
  'endedAt', ${fasts.endedAt}, 'targetHours', ${fasts.targetHours}
)`;

/**
 * Everything about a day besides its meals, in one statement: the targets in force, the days
 * with a meal or a fast (for the streaks), the water drunk against the goal, what was burned,
 * the day's fast, and the timed fast going now, whatever day it started on.
 */
async function dayFacts(userId: string, day: string, today: string): Promise<DayFacts> {
  const [facts] = await db.execute<DayFacts & Record<string, unknown>>(sql`
    select
      ${targetsOn(userId, day)} as targets,
      (
        select coalesce(json_agg(d.log_date order by d.log_date desc), '[]'::json)
        from (
          select log_date from (
            select ${mealLogs.logDate} as log_date
            from ${mealLogs}
            where ${mealLogs.userId} = ${userId} and ${mealLogs.logDate} <= ${today}
            union
            select ${fasts.fastDate}
            from ${fasts}
            where ${fasts.userId} = ${userId} and ${fasts.fastDate} <= ${today}
          ) days
          order by log_date desc
          limit ${MAX_STREAK_DAYS}
        ) d
      ) as logged_days,
      (select ${fastJson} from ${fasts} where ${fasts.userId} = ${userId} and ${fasts.fastDate} = ${day}) as fast,
      (
        select ${fastJson} from ${fasts}
        where ${fasts.userId} = ${userId} and ${fasts.startedAt} is not null and ${fasts.endedAt} is null
        limit 1
      ) as active_fast,
      (
        select coalesce(sum(${waterLogs.amountMl}), 0)::int
        from ${waterLogs}
        where ${waterLogs.userId} = ${userId} and ${waterLogs.logDate} = ${day}
      ) as water_ml,
      (select ${userSettings.waterGoalMl} from ${userSettings} where ${userSettings.userId} = ${userId}) as water_goal_ml,
      (
        select json_build_object(
          'burnedKcal', coalesce(sum(${exerciseLogs.caloriesKcal}), 0),
          'minutes', coalesce(sum(${exerciseLogs.durationMin}), 0),
          'steps', coalesce(sum(${exerciseLogs.steps}), 0)
        )
        from ${exerciseLogs}
        where ${exerciseLogs.userId} = ${userId} and ${exerciseLogs.logDate} = ${day}
      ) as exercise`);
  return facts;
}

export async function getDay(userId: string, date?: string) {
  const today = todayIn(await userTimezone(userId));
  const day = date ?? today;

  // Two statements, sent together: the day's meals with their items, and everything else.
  const [meals, facts] = await Promise.all([listMealsForDay(userId, day), dayFacts(userId, day, today)]);
  const { targets } = facts;
  // A past day's report shows the streak it had then, not today's.
  const streak = streaks(facts.logged_days, day, today);
  const goalMl = await waterGoalMl(userId, facts.water_goal_ml);
  const exercise = { ...facts.exercise, burnedKcal: Math.round(facts.exercise.burnedKcal * 10) / 10 };

  const totals = sumTotals(meals.map(m => m.totals));
  // Calories burned are added back to what is left to eat; the other nutrients are unaffected.
  const left = targets ? remaining(targets, totals) : null;
  if (left && left.caloriesKcal !== null) left.caloriesKcal = Math.round((left.caloriesKcal + exercise.burnedKcal) * 10) / 10;
  return {
    date: day,
    totals,
    targets,
    remaining: left,
    exercise,
    macroSplit: macroSplit(totals),
    byMealType: MEAL_TYPES.map(mealType => ({
      mealType,
      totals: sumTotals(meals.filter(m => m.mealType === mealType).map(m => m.totals)),
    })),
    water: { totalMl: facts.water_ml, goalMl, goalMet: facts.water_ml >= goalMl },
    meals,
    streak: streak.current,
    longestStreak: streak.longest,
    fast: presentFast(facts.fast),
    activeFast: presentFast(facts.active_fast),
  };
}

const TREND_KEYS = Object.keys(TREND_METRICS) as TrendMetric[];

/** Each day's total of every nutrient over a range, and today's targets: one statement whatever is asked for. */
async function readTrends(userId: string, range: TrendRange) {
  const today = todayIn(await userTimezone(userId));
  const from = addDays(today, -(TREND_RANGES[range] - 1));

  const sums = sql.join(
    TREND_KEYS.map(metric => sql`coalesce(sum(${mealLogItems[TREND_METRICS[metric]]}), 0) as ${sql.identifier(metric)}`),
    sql`, `,
  );
  const [{ targets, days }] = await db.execute<{ targets: Targets | null; days: ({ date: string } & Record<TrendMetric, number>)[] }>(sql`
    select
      ${targetsOn(userId, today)} as targets,
      (
        select coalesce(json_agg(t), '[]'::json)
        from (
          select ${mealLogs.logDate} as "date", ${sums}
          from ${mealLogs}
          inner join ${mealLogItems} on ${mealLogItems.mealLogId} = ${mealLogs.id}
          where ${mealLogs.userId} = ${userId} and ${mealLogs.logDate} >= ${from} and ${mealLogs.logDate} <= ${today}
          group by ${mealLogs.logDate}
        ) t
      ) as days`);

  /** One nutrient's chart out of what was read. */
  return (metric: TrendMetric) => {
    const key = TREND_METRICS[metric];
    const byDate = new Map(days.map(r => [r.date, Math.round(r[metric] * 10) / 10]));
    const series = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
      series.push({ date: d, value: byDate.get(d) ?? 0 });
    }

    // Averaged over days that have logs, so unlogged days do not drag it down. Today is left out
    // while it is going, as a half-logged day pulls the average down, unless it is the only one.
    const logged = [...byDate.values()];
    const finished = [...byDate].filter(([date]) => date !== today).map(([, value]) => value);
    const averaged = finished.length ? finished : logged;
    const average = averaged.length ? Math.round((averaged.reduce((a, b) => a + b, 0) / averaged.length) * 10) / 10 : 0;

    return { metric, range, target: targets?.[key] ?? null, average, daysLogged: logged.length, series };
  };
}

export async function getTrends(userId: string, metric: TrendMetric, range: TrendRange) {
  return (await readTrends(userId, range))(metric);
}

/** Every nutrient's chart for a range in one answer, so the app can switch between them without asking again. */
export async function getAllTrends(userId: string, range: TrendRange) {
  const chart = await readTrends(userId, range);
  return { range, metrics: Object.fromEntries(TREND_KEYS.map(metric => [metric, chart(metric)])) as Record<TrendMetric, ReturnType<typeof chart>> };
}
