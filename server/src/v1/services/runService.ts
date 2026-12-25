import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { exerciseLogs, type RoutePoint, runs } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { RUN_ACTIVITY, type RunKind } from '../../lib/runKinds';

export interface RunInput {
  /** Made by the app, so sending the same run twice stores it once. */
  id: string;
  title: string;
  startedAt: string;
  logDate: string;
  distanceM: number;
  durationS: number;
  caloriesKcal: number;
  route: RoutePoint[];
  /** Tracked as a run, a walk or a bike ride. Older apps send none and mean a run. */
  kind?: RunKind;
  /** Steps the phone counted while it was tracked. */
  steps?: number;
  /** Metres climbed, added up from the heights along the route. */
  elevationGainM?: number;
  /** The fastest stretch of a few seconds, in km/h, and the highest point above sea level. */
  maxSpeedKmh?: number;
  maxElevationM?: number;
}

const runColumns = {
  id: runs.id,
  title: runs.title,
  startedAt: runs.startedAt,
  logDate: runs.logDate,
  distanceM: runs.distanceM,
  durationS: runs.durationS,
  caloriesKcal: runs.caloriesKcal,
  route: runs.route,
  steps: runs.steps,
  elevationGainM: runs.elevationGainM,
  maxSpeedKmh: runs.maxSpeedKmh,
  maxElevationM: runs.maxElevationM,
  // Kept on the activity the run logged, so there is one place that says what it was.
  kind: sql<RunKind>`case ${exerciseLogs.activity} when 'walking' then 'walk' when 'cycling' then 'ride' else 'run' end`,
};

const MAX_LISTED = 100;

/** The user's runs with their routes, newest first. */
export function listRuns(userId: string, limit = 30) {
  return db
    .select(runColumns)
    .from(runs)
    .innerJoin(exerciseLogs, eq(exerciseLogs.id, runs.exerciseLogId))
    .where(eq(runs.userId, userId))
    .orderBy(desc(runs.startedAt))
    .limit(Math.min(limit, MAX_LISTED));
}

export async function getRun(userId: string, runId: string) {
  const [run] = await db
    .select(runColumns)
    .from(runs)
    .innerJoin(exerciseLogs, eq(exerciseLogs.id, runs.exerciseLogId))
    .where(and(eq(runs.id, runId), eq(runs.userId, userId)));
  if (!run) throw new AppError(404, 'NOT_FOUND', 'Run not found');
  return run;
}

/**
 * Stores a finished run, walk or ride and logs its calories as that activity for the day.
 * Sent again with the same id, only its title is taken: the app re-sends a run it is not
 * sure arrived, and when the user renames one.
 */
export async function saveRun(userId: string, input: RunInput) {
  await db.transaction(async tx => {
    const [existing] = await tx
      .select({ userId: runs.userId, exerciseLogId: runs.exerciseLogId })
      .from(runs)
      .where(eq(runs.id, input.id));
    if (existing) {
      // Someone else's run: say no more than that the id is taken.
      if (existing.userId !== userId) throw new AppError(409, 'CONFLICT', 'This run id is already in use');
      await tx.update(runs).set({ title: input.title }).where(eq(runs.id, input.id));
      return;
    }
    const [log] = await tx
      .insert(exerciseLogs)
      .values({
        userId,
        activity: RUN_ACTIVITY[input.kind ?? 'run'],
        durationMin: Math.max(1, Math.round(input.durationS / 60)),
        caloriesKcal: input.caloriesKcal,
        logDate: input.logDate,
      })
      .returning({ id: exerciseLogs.id });
    const { kind: _kind, ...run } = input;
    await tx.insert(runs).values({ ...run, startedAt: new Date(input.startedAt), userId, exerciseLogId: log.id });
  });
  return getRun(userId, input.id);
}

/** Removes the run and the activity it logged. */
export async function deleteRun(userId: string, runId: string) {
  const [deleted] = await db
    .delete(runs)
    .where(and(eq(runs.id, runId), eq(runs.userId, userId)))
    .returning({ exerciseLogId: runs.exerciseLogId });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Run not found');
  await db.delete(exerciseLogs).where(and(eq(exerciseLogs.id, deleted.exerciseLogId), eq(exerciseLogs.userId, userId)));
}
