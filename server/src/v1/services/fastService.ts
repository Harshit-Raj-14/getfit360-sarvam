import { and, asc, eq, gte, isNotNull, isNull, lte } from 'drizzle-orm';
import { db } from '../../db/client';
import { fasts } from '../../db/schema';
import { addDays, todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { userTimezone } from './weightService';

export type FastKind = (typeof fasts.kind.enumValues)[number];
/** The kinds that are a whole day's fast, marked with a tap; the other is a timed fast. */
export type DayFastKind = Exclude<FastKind, 'intermittent'>;

/** The longest a timed fast may run, and how far back one may be started or a day marked. */
const MAX_TIMED_HOURS = 72;
const MAX_DAYS_BACK = 366;
/** A phone's clock can be a little ahead of the server's. */
const CLOCK_SLACK_MS = 2 * 60_000;

const columns = {
  id: fasts.id,
  kind: fasts.kind,
  fastDate: fasts.fastDate,
  startedAt: fasts.startedAt,
  endedAt: fasts.endedAt,
  targetHours: fasts.targetHours,
};
type FastRow = { id: string; kind: FastKind; fastDate: string; startedAt: Date | null; endedAt: Date | null; targetHours: number | null };

/** No food all day: such a day is not judged on calories (and, nirjala, not on water either). */
export const skipsFood = (kind: FastKind | null | undefined) => kind === 'full' || kind === 'nirjala';

/** How long a timed fast lasted, or has lasted so far while it is going, in hours to one decimal place. */
export function fastHours(f: { startedAt: Date | string | null; endedAt: Date | string | null }, now: Date = new Date()): number | null {
  if (!f.startedAt) return null;
  const end = f.endedAt ? new Date(f.endedAt) : now;
  return Math.max(0, Math.round(((end.getTime() - new Date(f.startedAt).getTime()) / 3_600_000) * 10) / 10);
}

/** A fast as the app gets it. */
function present(f: FastRow, now: Date = new Date()) {
  return {
    id: f.id,
    kind: f.kind,
    fastDate: f.fastDate,
    startedAt: f.startedAt?.toISOString() ?? null,
    endedAt: f.endedAt?.toISOString() ?? null,
    targetHours: f.targetHours,
    running: f.startedAt !== null && f.endedAt === null,
    hours: fastHours(f, now),
  };
}
export type Fast = ReturnType<typeof present>;

async function findOwn(userId: string, fastId: string): Promise<FastRow> {
  const [row] = await db.select(columns).from(fasts).where(and(eq(fasts.id, fastId), eq(fasts.userId, userId))).limit(1);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Fast not found');
  return row;
}

/** A moment the user gave: not in the future, and not further back than a timed fast can run. */
function checkMoment(at: Date, what: string) {
  const now = Date.now();
  if (at.getTime() > now + CLOCK_SLACK_MS) throw new AppError(400, 'VALIDATION_ERROR', `The ${what} can't be in the future`);
  if (at.getTime() < now - MAX_TIMED_HOURS * 3_600_000) throw new AppError(400, 'VALIDATION_ERROR', `The ${what} is too long ago`);
}

function checkLength(startedAt: Date, endedAt: Date) {
  if (endedAt < startedAt) throw new AppError(400, 'VALIDATION_ERROR', 'A fast must end after it starts');
  if (endedAt.getTime() - startedAt.getTime() > MAX_TIMED_HOURS * 3_600_000) {
    throw new AppError(400, 'VALIDATION_ERROR', `A timed fast can last at most ${MAX_TIMED_HOURS} hours`);
  }
}

/** The fasts in a range of days, oldest first. */
export async function listFasts(userId: string, range: { from?: string; to?: string }) {
  const to = range.to ?? todayIn(await userTimezone(userId));
  const from = range.from ?? addDays(to, -30);
  const rows = await db
    .select(columns)
    .from(fasts)
    .where(and(eq(fasts.userId, userId), gte(fasts.fastDate, from), lte(fasts.fastDate, to)))
    .orderBy(asc(fasts.fastDate));
  const now = new Date();
  return rows.map(r => present(r, now));
}

/** The timed fast that is going now, if there is one. */
export async function activeFast(userId: string) {
  const [row] = await db
    .select(columns)
    .from(fasts)
    .where(and(eq(fasts.userId, userId), isNotNull(fasts.startedAt), isNull(fasts.endedAt)))
    .limit(1);
  return row ? present(row) : null;
}

/**
 * Marks a day as a whole day's fast, or changes the kind of one already marked. A finished
 * timed fast on that day becomes the day's fast and keeps its times; one still going has to
 * be ended first.
 */
export async function markFastDay(userId: string, input: { kind: DayFastKind; date?: string }) {
  const today = todayIn(await userTimezone(userId));
  const date = input.date ?? today;
  if (date > today) throw new AppError(400, 'VALIDATION_ERROR', "A day that hasn't come yet can't be marked as a fast");
  if (date < addDays(today, -MAX_DAYS_BACK)) throw new AppError(400, 'VALIDATION_ERROR', 'That day is too long ago');

  const [existing] = await db
    .select(columns)
    .from(fasts)
    .where(and(eq(fasts.userId, userId), eq(fasts.fastDate, date)))
    .limit(1);
  if (existing?.startedAt && !existing.endedAt) {
    throw new AppError(409, 'FAST_RUNNING', 'End the timed fast you have going before marking the day');
  }
  const [row] = existing
    ? await db.update(fasts).set({ kind: input.kind }).where(eq(fasts.id, existing.id)).returning(columns)
    : await db.insert(fasts).values({ userId, kind: input.kind, fastDate: date }).returning(columns);
  return present(row);
}

/** Starts a timed fast, now or at a moment already past (for one the user forgot to start). */
export async function startFast(userId: string, input: { targetHours: number; startedAt?: string }) {
  const startedAt = input.startedAt ? new Date(input.startedAt) : new Date();
  checkMoment(startedAt, 'start');
  if (await activeFast(userId)) throw new AppError(409, 'FAST_RUNNING', 'You already have a fast going');

  const fastDate = todayIn(await userTimezone(userId), startedAt);
  const [taken] = await db
    .select({ id: fasts.id })
    .from(fasts)
    .where(and(eq(fasts.userId, userId), eq(fasts.fastDate, fastDate)))
    .limit(1);
  if (taken) throw new AppError(409, 'FAST_EXISTS', 'That day already has a fast. Remove it to start a timed one.');

  const [row] = await db
    .insert(fasts)
    .values({ userId, kind: 'intermittent', fastDate, startedAt, targetHours: input.targetHours })
    .returning(columns);
  return present(row);
}

/** Ends a timed fast, now or at a moment already past. */
export async function endFast(userId: string, fastId: string, input: { endedAt?: string }) {
  const fast = await findOwn(userId, fastId);
  if (!fast.startedAt || fast.endedAt) throw new AppError(409, 'FAST_NOT_RUNNING', 'This fast is not going');
  const endedAt = input.endedAt ? new Date(input.endedAt) : new Date();
  if (endedAt.getTime() > Date.now() + CLOCK_SLACK_MS) throw new AppError(400, 'VALIDATION_ERROR', "The end can't be in the future");
  checkLength(fast.startedAt, endedAt);
  const [row] = await db.update(fasts).set({ endedAt }).where(eq(fasts.id, fast.id)).returning(columns);
  return present(row);
}

/** Corrects a timed fast: when it started or ended, or the hours it aims for. */
export async function updateFast(userId: string, fastId: string, input: { startedAt?: string; endedAt?: string; targetHours?: number }) {
  const fast = await findOwn(userId, fastId);
  if (!fast.startedAt) throw new AppError(400, 'VALIDATION_ERROR', "A day's fast has no times to change");
  const startedAt = input.startedAt ? new Date(input.startedAt) : fast.startedAt;
  const endedAt = input.endedAt ? new Date(input.endedAt) : fast.endedAt;
  if (input.startedAt) checkMoment(startedAt, 'start');
  if (endedAt) {
    if (endedAt.getTime() > Date.now() + CLOCK_SLACK_MS) throw new AppError(400, 'VALIDATION_ERROR', "The end can't be in the future");
    checkLength(startedAt, endedAt);
  }
  // A new start can move the fast to another day, which must not already have one.
  const fastDate = todayIn(await userTimezone(userId), startedAt);
  if (fastDate !== fast.fastDate) {
    const [taken] = await db
      .select({ id: fasts.id })
      .from(fasts)
      .where(and(eq(fasts.userId, userId), eq(fasts.fastDate, fastDate)))
      .limit(1);
    if (taken) throw new AppError(409, 'FAST_EXISTS', 'The day that start falls on already has a fast');
  }
  const [row] = await db
    .update(fasts)
    .set({ startedAt, endedAt, fastDate, ...(input.targetHours !== undefined ? { targetHours: input.targetHours } : {}) })
    .where(eq(fasts.id, fast.id))
    .returning(columns);
  return present(row);
}

export async function deleteFast(userId: string, fastId: string) {
  const [deleted] = await db
    .delete(fasts)
    .where(and(eq(fasts.id, fastId), eq(fasts.userId, userId)))
    .returning({ id: fasts.id });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Fast not found');
  return { id: deleted.id };
}
