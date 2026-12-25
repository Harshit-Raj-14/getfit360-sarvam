import { sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { exerciseLogs, fasts, mealLogItems, mealLogs, nutritionGoals, userSettings, waterLogs } from '../../db/schema';
import { addDays, todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { caloriesOnTarget, proteinMet } from '../../lib/goalRules';
import { type FastKind, fastHours, skipsFood } from './fastService';
import { waterGoalMl } from './settingsService';
import { userTimezone } from './weightService';

const MAX_RANGE_DAYS = 366;
const round1 = (n: number) => Math.round(n * 10) / 10;

interface ProgressDay {
  date: string;
  logged: boolean;
  caloriesKcal: number;
  caloriesTarget: number | null;
  caloriesMet: boolean;
  proteinG: number;
  proteinTarget: number | null;
  proteinMet: boolean;
  waterMl: number;
  waterMet: boolean;
  burnedKcal: number;
  goalMet: boolean;
  /** The day's fast, if it was one: its kind, and how long a timed one lasted (so far). */
  fast: { kind: FastKind; hours: number | null } | null;
}

/**
 * How far before a range to read for a streak that runs into it: a month, and further back only
 * when a streak fills all of that. The last step matches the longest streak the home screen counts.
 */
const STREAK_LOOKBACK_DAYS = [31, 366, 3650];

/**
 * One statement: what was eaten, drunk and burned on each day from `from` to `to`, every goal
 * the user has had, the fasts, and their water goal.
 */
async function readRange(userId: string, from: string, to: string) {
  const [read] = await db.execute<{
    eaten: { date: string; caloriesKcal: number; proteinG: number }[];
    water: { date: string; totalMl: number }[];
    burned: { date: string; burnedKcal: number }[];
    goals: { effectiveFrom: string; effectiveTo: string | null; caloriesKcal: number; proteinG: number }[];
    fasts: { date: string; kind: FastKind; startedAt: string | null; endedAt: string | null }[];
    water_goal_ml: number | null;
  }>(sql`
    select
      (
        select coalesce(json_agg(t), '[]'::json)
        from (
          select
            ${mealLogs.logDate} as "date",
            coalesce(sum(${mealLogItems.caloriesKcal}), 0) as "caloriesKcal",
            coalesce(sum(${mealLogItems.proteinG}), 0) as "proteinG"
          from ${mealLogs}
          inner join ${mealLogItems} on ${mealLogItems.mealLogId} = ${mealLogs.id}
          where ${mealLogs.userId} = ${userId} and ${mealLogs.logDate} >= ${from} and ${mealLogs.logDate} <= ${to}
          group by ${mealLogs.logDate}
        ) t
      ) as eaten,
      (
        select coalesce(json_agg(t), '[]'::json)
        from (
          select ${waterLogs.logDate} as "date", sum(${waterLogs.amountMl}) as "totalMl"
          from ${waterLogs}
          where ${waterLogs.userId} = ${userId} and ${waterLogs.logDate} >= ${from} and ${waterLogs.logDate} <= ${to}
          group by ${waterLogs.logDate}
        ) t
      ) as water,
      (
        select coalesce(json_agg(t), '[]'::json)
        from (
          select ${exerciseLogs.logDate} as "date", coalesce(sum(${exerciseLogs.caloriesKcal}), 0) as "burnedKcal"
          from ${exerciseLogs}
          where ${exerciseLogs.userId} = ${userId} and ${exerciseLogs.logDate} >= ${from} and ${exerciseLogs.logDate} <= ${to}
          group by ${exerciseLogs.logDate}
        ) t
      ) as burned,
      (
        select coalesce(json_agg(t), '[]'::json)
        from (
          select
            ${nutritionGoals.effectiveFrom} as "effectiveFrom",
            ${nutritionGoals.effectiveTo} as "effectiveTo",
            ${nutritionGoals.caloriesKcal} as "caloriesKcal",
            ${nutritionGoals.proteinG} as "proteinG"
          from ${nutritionGoals}
          where ${nutritionGoals.userId} = ${userId}
        ) t
      ) as goals,
      (
        select coalesce(json_agg(t), '[]'::json)
        from (
          select ${fasts.fastDate} as "date", ${fasts.kind} as "kind", ${fasts.startedAt} as "startedAt", ${fasts.endedAt} as "endedAt"
          from ${fasts}
          where ${fasts.userId} = ${userId} and ${fasts.fastDate} >= ${from} and ${fasts.fastDate} <= ${to}
        ) t
      ) as fasts,
      (select ${userSettings.waterGoalMl} from ${userSettings} where ${userSettings.userId} = ${userId}) as water_goal_ml`);
  return { ...read, waterGoal: await waterGoalMl(userId, read.water_goal_ml) };
}

/** Each day from `from` to `to`, judged against that day's goal, and the days something was eaten. */
function buildDays(read: Awaited<ReturnType<typeof readRange>>, from: string, to: string) {
  const { eaten, water, burned, goals } = read;
  const settings = { waterGoalMl: read.waterGoal };

  const eatenBy = new Map(eaten.map(r => [r.date, r]));
  const waterBy = new Map(water.map(r => [r.date, r.totalMl]));
  const burnedBy = new Map(burned.map(r => [r.date, r.burnedKcal]));
  const now = new Date();
  const fastBy = new Map(read.fasts.map(f => [f.date, { kind: f.kind, hours: fastHours(f, now) }]));
  const goalOn = (date: string) =>
    goals.find(g => g.effectiveFrom <= date && (g.effectiveTo === null || g.effectiveTo >= date)) ?? null;

  const days: ProgressDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const food = eatenBy.get(date);
    const goal = goalOn(date);
    const waterMl = waterBy.get(date) ?? 0;
    const fast = fastBy.get(date) ?? null;
    // A fast counts as logging the day, meal or not: fasting does not break the streak.
    const logged = food !== undefined || fast !== null;
    const burnedKcal = round1(burnedBy.get(date) ?? 0);

    // Burned calories are added back to the budget, so the day is judged on food minus exercise.
    const caloriesMet = food && goal ? caloriesOnTarget(food.caloriesKcal - burnedKcal, goal.caloriesKcal) : false;
    const proteinOk = food && goal ? proteinMet(food.proteinG, goal.proteinG) : false;

    days.push({
      date,
      logged,
      caloriesKcal: round1(food?.caloriesKcal ?? 0),
      caloriesTarget: goal?.caloriesKcal ?? null,
      caloriesMet,
      proteinG: round1(food?.proteinG ?? 0),
      proteinTarget: goal?.proteinG ?? null,
      proteinMet: proteinOk,
      waterMl,
      waterMet: waterMl >= settings.waterGoalMl,
      burnedKcal,
      goalMet: caloriesMet && proteinOk,
      fast,
    });
  }

  return { all: days, eaten: new Set(eatenBy.keys()) };
}

/**
 * The streaks as of the last day, and the best run that reaches into the range from `from` on.
 * `all` starts before `from`, so a run going on when the range starts is counted whole. Today
 * does not break a run until it is over, and an excused day (a goal there was no way to meet,
 * like water on a nirjala fast) neither breaks a run nor adds to it. `cut` is set when some
 * streak never broke in the days read before `from`, so it may have started earlier still.
 */
export function streaksOf(all: ProgressDay[], eaten: Set<string>, from: string, today: string) {
  let cut = false;
  const runs = (hit: (d: ProgressDay) => boolean, excused: (d: ProgressDay) => boolean = () => false) => {
    let best = 0;
    let run = 0;
    let brokeBefore = false;
    for (const d of all) {
      if (hit(d)) run += 1;
      else if (!excused(d)) {
        run = 0;
        if (d.date < from) brokeBefore = true;
      }
      if (d.date >= from) best = Math.max(best, run);
    }
    if (!brokeBefore) cut = true;
    let current = 0;
    for (let i = all.length - 1; i >= 0; i--) {
      if (hit(all[i])) current += 1;
      else if (excused(all[i]) || (i === all.length - 1 && all[i].date === today)) continue;
      else break;
    }
    return { current, best };
  };
  const logging = runs(d => d.logged);
  // A day without food is no failure of the food goal, and a nirjala day none of the water goal.
  // Only while nothing was eaten: a fast given up with a meal is judged like any other day.
  const goal = runs(d => d.goalMet, d => skipsFood(d.fast?.kind) && !eaten.has(d.date));
  const water = runs(d => d.waterMet, d => d.fast?.kind === 'nirjala' && !eaten.has(d.date));
  return { logging, goal, water, cut };
}

/**
 * Day-by-day goal tracking for a date range (default: the current month so far):
 * what was eaten against that day's targets, water against the water goal, and
 * the streaks that follow from it.
 */
export async function getProgress(userId: string, range: { from?: string; to?: string }) {
  const today = todayIn(await userTimezone(userId));
  const to = range.to && range.to < today ? range.to : today;
  const from = range.from ?? `${to.slice(0, 7)}-01`;
  if (from > to) throw new AppError(400, 'VALIDATION_ERROR', '`from` must not be after `to`');
  if (addDays(from, MAX_RANGE_DAYS) < to) throw new AppError(400, 'VALIDATION_ERROR', 'Range is too long');

  // A streak going on when the range starts began before it, so earlier days are read as well.
  let read!: Awaited<ReturnType<typeof readRange>>;
  let built!: ReturnType<typeof buildDays>;
  let streaks!: ReturnType<typeof streaksOf>;
  for (const back of STREAK_LOOKBACK_DAYS) {
    const loadFrom = addDays(from, -back);
    read = await readRange(userId, loadFrom, to);
    built = buildDays(read, loadFrom, to);
    streaks = streaksOf(built.all, built.eaten, from, today);
    if (!streaks.cut) break;
  }
  const { eaten } = built;
  const days = built.all.filter(d => d.date >= from);

  const loggedDays = days.filter(d => d.logged);
  // The calorie average is over the days something was eaten: a fast would pull it towards nothing.
  // Today is left out while it is going, as a half-logged day pulls the average down, unless it is
  // the only day there is.
  const eatingDays = days.filter(d => eaten.has(d.date));
  const finishedEatingDays = eatingDays.filter(d => d.date !== today);
  const averagedDays = finishedEatingDays.length ? finishedEatingDays : eatingDays;
  const fastDays = days.filter(d => d.fast !== null);
  const kindCount = (kind: FastKind) => fastDays.filter(d => d.fast?.kind === kind).length;
  const timedHours = fastDays.flatMap(d => (d.fast?.kind === 'intermittent' && d.fast.hours !== null ? [d.fast.hours] : []));
  return {
    from,
    to,
    waterGoalMl: read.waterGoal,
    summary: {
      days: days.length,
      daysLogged: loggedDays.length,
      daysGoalMet: days.filter(d => d.goalMet).length,
      daysCaloriesMet: days.filter(d => d.caloriesMet).length,
      daysProteinMet: days.filter(d => d.proteinMet).length,
      daysWaterMet: days.filter(d => d.waterMet).length,
      averageCaloriesKcal: averagedDays.length
        ? Math.round(averagedDays.reduce((a, d) => a + d.caloriesKcal, 0) / averagedDays.length)
        : 0,
      loggingStreak: streaks.logging,
      goalStreak: streaks.goal,
      waterStreak: streaks.water,
      fasting: {
        days: fastDays.length,
        byKind: { full: kindCount('full'), nirjala: kindCount('nirjala'), vrat: kindCount('vrat'), intermittent: kindCount('intermittent') },
        /** Timed fasts: how long they lasted on average, and the longest. */
        averageHours: timedHours.length ? round1(timedHours.reduce((a, h) => a + h, 0) / timedHours.length) : null,
        longestHours: timedHours.length ? Math.max(...timedHours) : null,
      },
    },
    days,
  };
}
