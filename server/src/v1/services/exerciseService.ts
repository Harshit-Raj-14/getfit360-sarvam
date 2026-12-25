import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { exerciseLogs, runs } from '../../db/schema';
import { todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { userTimezone } from './weightService';

export interface ExerciseInput {
  activity: string;
  title?: string | null;
  intensity?: 'light' | 'moderate' | 'vigorous' | null;
  durationMin?: number | null;
  steps?: number | null;
  caloriesKcal: number;
  logDate?: string;
}

const logColumns = {
  id: exerciseLogs.id,
  activity: exerciseLogs.activity,
  // The name the user gave it. A tracked run or walk is named on the run itself.
  title: sql<string | null>`coalesce(${exerciseLogs.title}, ${runs.title})`,
  intensity: exerciseLogs.intensity,
  durationMin: exerciseLogs.durationMin,
  steps: exerciseLogs.steps,
  caloriesKcal: exerciseLogs.caloriesKcal,
  logDate: exerciseLogs.logDate,
  loggedAt: exerciseLogs.loggedAt,
  // Set when the entry is a run or walk tracked with the app: the app opens its route from here.
  runId: runs.id,
};

/** Everything logged as burned on one day, with the day's totals. */
export async function getExerciseDay(userId: string, logDate?: string) {
  const date = logDate ?? todayIn(await userTimezone(userId));
  const logs = await db
    .select(logColumns)
    .from(exerciseLogs)
    .leftJoin(runs, eq(runs.exerciseLogId, exerciseLogs.id))
    .where(and(eq(exerciseLogs.userId, userId), eq(exerciseLogs.logDate, date)))
    .orderBy(asc(exerciseLogs.loggedAt));
  return {
    date,
    burnedKcal: Math.round(logs.reduce((sum, l) => sum + l.caloriesKcal, 0) * 10) / 10,
    minutes: logs.reduce((sum, l) => sum + (l.durationMin ?? 0), 0),
    steps: logs.reduce((sum, l) => sum + (l.steps ?? 0), 0),
    logs,
  };
}

export async function logExercise(userId: string, input: ExerciseInput) {
  const logDate = input.logDate ?? todayIn(await userTimezone(userId));
  await db.insert(exerciseLogs).values({ ...input, title: input.title || null, userId, logDate });
  return getExerciseDay(userId, logDate);
}

/** Names an activity, or with an empty name takes its name away. */
export async function renameExerciseLog(userId: string, logId: string, title: string) {
  const [log] = await db
    .select({ logDate: exerciseLogs.logDate, activity: exerciseLogs.activity, runId: runs.id })
    .from(exerciseLogs)
    .leftJoin(runs, eq(runs.exerciseLogId, exerciseLogs.id))
    .where(and(eq(exerciseLogs.id, logId), eq(exerciseLogs.userId, userId)));
  if (!log) throw new AppError(404, 'NOT_FOUND', 'Activity not found');
  if (log.activity === PHONE_STEPS) throw new AppError(400, 'VALIDATION_ERROR', 'Steps counted by the phone cannot be named');
  // A tracked run or walk has one name, kept on the run, and is never without one.
  if (log.runId) {
    if (title) await db.update(runs).set({ title }).where(eq(runs.id, log.runId));
  } else {
    await db.update(exerciseLogs).set({ title: title || null }).where(eq(exerciseLogs.id, logId));
  }
  return getExerciseDay(userId, log.logDate);
}

/** The activity key of the one entry a day that holds the steps counted by the phone. */
export const PHONE_STEPS = 'steps_auto';

/**
 * Sets the day's steps as counted by the phone. There is one such entry a day: the app sends
 * the running total as it grows, and each time it replaces the last. Zero steps removes it.
 */
export async function setPhoneSteps(userId: string, input: { steps: number; caloriesKcal: number; logDate?: string }) {
  const logDate = input.logDate ?? todayIn(await userTimezone(userId));
  const mine = and(eq(exerciseLogs.userId, userId), eq(exerciseLogs.logDate, logDate), eq(exerciseLogs.activity, PHONE_STEPS));

  if (input.steps === 0) {
    await db.delete(exerciseLogs).where(mine);
  } else {
    // The usual case is one statement: the day's entry is there and takes the new count.
    const updated = await db
      .update(exerciseLogs)
      .set({ steps: input.steps, caloriesKcal: input.caloriesKcal })
      .where(mine)
      .returning({ id: exerciseLogs.id, loggedAt: exerciseLogs.loggedAt });
    if (updated.length === 0) {
      await db.insert(exerciseLogs).values({ steps: input.steps, caloriesKcal: input.caloriesKcal, userId, logDate, activity: PHONE_STEPS });
    } else if (updated.length > 1) {
      // Two phones sending at the same moment can each add one; fold them back into the first.
      const [, ...extra] = updated.sort((a, b) => a.loggedAt.getTime() - b.loggedAt.getTime());
      await db.delete(exerciseLogs).where(
        inArray(
          exerciseLogs.id,
          extra.map(e => e.id),
        ),
      );
    }
  }
  return getExerciseDay(userId, logDate);
}

export async function deleteExerciseLog(userId: string, logId: string) {
  const [deleted] = await db
    .delete(exerciseLogs)
    .where(and(eq(exerciseLogs.id, logId), eq(exerciseLogs.userId, userId)))
    .returning({ logDate: exerciseLogs.logDate });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Activity not found');
  return getExerciseDay(userId, deleted.logDate);
}
