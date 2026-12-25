import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { knownTimezone } from '../../auth/services/accountService';
import { db, Executor } from '../../db/client';
import { profiles, weightLogs } from '../../db/schema';
import { addDays, todayIn } from '../../lib/dates';

const weightColumns = {
  id: weightLogs.id,
  weightKg: weightLogs.weightKg,
  loggedOn: weightLogs.loggedOn,
  remarks: weightLogs.remarks,
  createdAt: weightLogs.createdAt,
};

/**
 * The user's timezone. Read with their account state at the start of the request, so this
 * is normally answered without a trip to the database.
 */
export async function userTimezone(userId: string, ex: Executor = db): Promise<string> {
  const known = knownTimezone(userId);
  if (known) return known;
  const [row] = await ex.select({ timezone: profiles.timezone }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return row?.timezone ?? 'UTC';
}

/** One weight per user per day: logging again on the same day replaces it. */
export async function logWeight(
  userId: string,
  input: { weightKg: number; loggedOn?: string; remarks?: string | null },
  ex: Executor = db,
) {
  const loggedOn = input.loggedOn ?? todayIn(await userTimezone(userId, ex));
  const [row] = await ex
    .insert(weightLogs)
    .values({ userId, weightKg: input.weightKg, loggedOn, remarks: input.remarks ?? null })
    .onConflictDoUpdate({
      target: [weightLogs.userId, weightLogs.loggedOn],
      set: { weightKg: input.weightKg, remarks: input.remarks ?? null },
    })
    .returning(weightColumns);
  return row;
}

export async function latestWeightKg(userId: string, ex: Executor = db): Promise<number | null> {
  const [row] = await ex
    .select({ weightKg: weightLogs.weightKg })
    .from(weightLogs)
    .where(eq(weightLogs.userId, userId))
    .orderBy(desc(weightLogs.loggedOn))
    .limit(1);
  return row?.weightKg ?? null;
}

export async function listWeights(userId: string, range: { from?: string; to?: string }) {
  const to = range.to ?? todayIn(await userTimezone(userId));
  const from = range.from ?? addDays(to, -90);
  return db
    .select(weightColumns)
    .from(weightLogs)
    .where(and(eq(weightLogs.userId, userId), gte(weightLogs.loggedOn, from), lte(weightLogs.loggedOn, to)))
    .orderBy(asc(weightLogs.loggedOn));
}
