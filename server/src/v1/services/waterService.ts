import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { userSettings, waterLogs } from '../../db/schema';
import { todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { waterGoalMl } from './settingsService';
import { userTimezone } from './weightService';

const logColumns = { id: waterLogs.id, amountMl: waterLogs.amountMl, logDate: waterLogs.logDate, loggedAt: waterLogs.loggedAt };

export async function waterTotalMl(userId: string, logDate: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${waterLogs.amountMl}), 0)`.mapWith(Number) })
    .from(waterLogs)
    .where(and(eq(waterLogs.userId, userId), eq(waterLogs.logDate, logDate)));
  return row.total;
}

export async function getWaterDay(userId: string, logDate?: string) {
  const date = logDate ?? todayIn(await userTimezone(userId));
  // The goal and the day's entries in one statement: a row per entry, or one row with no
  // entry on a day without water.
  const rows = await db
    .select({ goalMl: userSettings.waterGoalMl, log: logColumns })
    .from(userSettings)
    .leftJoin(waterLogs, and(eq(waterLogs.userId, userSettings.userId), eq(waterLogs.logDate, date)))
    .where(eq(userSettings.userId, userId))
    .orderBy(asc(waterLogs.loggedAt));

  // No row at all: this user's settings have never been read. They are made, and the entries read by themselves.
  const goalMl = rows[0]?.goalMl ?? (await waterGoalMl(userId, null));
  const logs = rows.length
    ? rows.flatMap(r => (r.log ? [r.log] : []))
    : await db
        .select(logColumns)
        .from(waterLogs)
        .where(and(eq(waterLogs.userId, userId), eq(waterLogs.logDate, date)))
        .orderBy(asc(waterLogs.loggedAt));

  const totalMl = logs.reduce((sum, l) => sum + l.amountMl, 0);
  return {
    date,
    totalMl,
    goalMl,
    remainingMl: Math.max(goalMl - totalMl, 0),
    goalMet: totalMl >= goalMl,
    logs,
  };
}

export async function logWater(userId: string, input: { amountMl: number; logDate?: string }) {
  const logDate = input.logDate ?? todayIn(await userTimezone(userId));
  await db.insert(waterLogs).values({ userId, amountMl: input.amountMl, logDate });
  return getWaterDay(userId, logDate);
}

export async function deleteWaterLog(userId: string, logId: string) {
  const [deleted] = await db
    .delete(waterLogs)
    .where(and(eq(waterLogs.id, logId), eq(waterLogs.userId, userId)))
    .returning({ logDate: waterLogs.logDate });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Water entry not found');
  return getWaterDay(userId, deleted.logDate);
}

/** Every glass is kept for this many days; older days are kept as one total each. */
const DAYS_KEPT_IN_FULL = 7;

/**
 * Folds each day older than a week into a single row holding that day's total, so the table
 * grows by one row per person per day and not one per glass. Totals, goals and streaks are
 * unchanged; only the times of the individual glasses of old days are let go.
 * Safe to run at any time and as often as wanted: a day already folded is left alone.
 */
export async function compactOldWater(): Promise<number> {
  const folded = await db.execute<{ user_id: string }>(sql`
    with old as (
      select user_id, log_date, sum(amount_ml)::int as total, max(logged_at) as last_at
      from water_logs
      where log_date < current_date - ${DAYS_KEPT_IN_FULL}::int
      group by user_id, log_date
      having count(*) > 1
    ),
    gone as (
      delete from water_logs w using old o
      where w.user_id = o.user_id and w.log_date = o.log_date
    )
    insert into water_logs (user_id, amount_ml, log_date, logged_at)
    select user_id, total, log_date, last_at from old
    returning user_id`);
  return folded.length;
}
