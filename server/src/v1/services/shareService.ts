import { and, count, desc, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { profiles, pushTokens, reportShares } from '../../db/schema';
import { displayName } from '../../lib/community';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { sendPush } from '../../lib/push';
import { buildReportSnapshot } from './reportService';

// Sharing a day's report with another user of the app. The report is kept as it was when it
// was shared (the same snapshot the community keeps), so what the other person sees does not
// change if the day is edited later. Sharing the same day with the same person again
// replaces what they had.

const MAX_SHARES_A_DAY = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Direction = 'in' | 'out';

const personColumns = { id: profiles.id, username: profiles.username, firstName: profiles.firstName };
type PersonRow = { id: string; username: string | null; firstName: string | null };

/** What one user sees of another: their username, and a name to show. */
export const toPerson = (row: PersonRow) => ({ id: row.id, username: row.username, name: displayName(row.username, row.firstName) });

/** The active account with this username, whatever the letter case. */
export async function findByUsername(username: string) {
  const [found] = await db
    .select(personColumns)
    .from(profiles)
    .where(and(eq(sql`lower(${profiles.username})`, username.trim().toLowerCase()), eq(profiles.status, 'active')))
    .limit(1);
  return found ?? null;
}

async function person(userId: string) {
  const [row] = await db.select(personColumns).from(profiles).where(eq(profiles.id, userId)).limit(1);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'User not found');
  return row;
}

/** Tells a user's phones about something. A failed push never fails what caused it. */
export async function notify(userId: string, message: { title: string; body: string; data?: Record<string, unknown> }) {
  try {
    const tokens = await db.select({ token: pushTokens.token }).from(pushTokens).where(eq(pushTokens.userId, userId));
    if (tokens.length > 0) await sendPush(tokens.map(t => t.token), message);
  } catch (err) {
    logger.warn({ err }, 'A notification could not be sent');
  }
}

export async function shareReport(fromUserId: string, username: string, date?: string) {
  const to = await findByUsername(username);
  if (!to) throw new AppError(404, 'USER_NOT_FOUND', 'No one has that username. Please enter a valid username');
  if (to.id === fromUserId) throw new AppError(400, 'OWN_USERNAME', 'That is your own username. Enter someone else’s');

  const [recent] = await db
    .select({ shares: count() })
    .from(reportShares)
    .where(and(eq(reportShares.fromUserId, fromUserId), eq(reportShares.auto, false), gte(reportShares.createdAt, new Date(Date.now() - DAY_MS))));
  if ((recent?.shares ?? 0) >= MAX_SHARES_A_DAY) {
    throw new AppError(429, 'TOO_MANY_SHARES', `You can share ${MAX_SHARES_A_DAY} reports a day. Try again tomorrow.`);
  }

  const report = await buildReportSnapshot(fromUserId, date);
  if (report.meals.length === 0) throw new AppError(400, 'NOTHING_TO_SHARE', 'Nothing is logged on that day yet');

  const [share] = await db
    .insert(reportShares)
    .values({ fromUserId, toUserId: to.id, reportDate: report.date, report })
    // Shared again: the other person gets the day as it is now, and it counts as new.
    .onConflictDoUpdate({
      target: [reportShares.fromUserId, reportShares.toUserId, reportShares.reportDate],
      set: { report, auto: false, seenAt: null, createdAt: new Date() },
    })
    .returning({ id: reportShares.id, date: reportShares.reportDate });

  const from = toPerson(await person(fromUserId));
  await notify(to.id, {
    title: 'A report was shared with you',
    body: `${from.name} shared their report for ${report.date} with you`,
    data: { type: 'report_shared', shareId: share.id, fromUserId },
  });
  return { ...share, to: toPerson(to) };
}

/**
 * The number on the bell: reports sent to this user that they have not opened. `requests`
 * counted dietitians waiting for an answer; a dietitian now adds a client with the client's
 * code, so there is never one waiting. The app still reads the field.
 */
export async function shareSummary(userId: string) {
  const [unseen] = await db
    .select({ n: count() })
    .from(reportShares)
    .where(and(eq(reportShares.toUserId, userId), eq(reportShares.auto, false), isNull(reportShares.seenAt)));
  return { unseen: unseen?.n ?? 0, requests: 0 };
}

/**
 * The people on the other end of this user's shares, most recent first: who shared with
 * them ("in") or whom they shared with ("out"). `auto` listed reports that reached a
 * dietitian by themselves; a dietitian now reads a client's days live, so it is always empty.
 */
export async function listPeople(userId: string, direction: Direction) {
  const mine = direction === 'in' ? reportShares.toUserId : reportShares.fromUserId;
  const theirs = direction === 'in' ? reportShares.fromUserId : reportShares.toUserId;
  const rows = await db
    .select({
      ...personColumns,
      reports: count(),
      unseen: sql<number>`count(*) filter (where ${reportShares.seenAt} is null)`.mapWith(Number),
      latestAt: sql<Date>`max(${reportShares.createdAt})`.mapWith(v => new Date(v as string)),
    })
    .from(reportShares)
    .innerJoin(profiles, eq(profiles.id, theirs))
    .where(and(eq(mine, userId), eq(reportShares.auto, false), eq(profiles.status, 'active')))
    .groupBy(profiles.id, profiles.username, profiles.firstName)
    .orderBy(desc(sql`max(${reportShares.createdAt})`));

  const entry = (row: (typeof rows)[number]) => ({
    user: toPerson(row),
    reports: row.reports,
    // Only the receiver has anything to open.
    unseen: direction === 'in' ? row.unseen : 0,
    latestAt: row.latestAt,
  });
  return { people: rows.map(entry), auto: [] as ReturnType<typeof entry>[] };
}

/** Every report between this user and one other, in one direction, newest day first. */
export async function listWith(userId: string, otherId: string, direction: Direction) {
  const [other, rows] = await Promise.all([
    person(otherId),
    db
      .select({ id: reportShares.id, date: reportShares.reportDate, seenAt: reportShares.seenAt, sharedAt: reportShares.createdAt })
      .from(reportShares)
      .where(
        and(
          eq(reportShares.auto, false),
          direction === 'in'
            ? and(eq(reportShares.toUserId, userId), eq(reportShares.fromUserId, otherId))
            : and(eq(reportShares.fromUserId, userId), eq(reportShares.toUserId, otherId)),
        ),
      )
      .orderBy(desc(reportShares.reportDate)),
  ]);
  return {
    user: toPerson(other),
    reports: rows.map(r => ({ id: r.id, date: r.date, auto: false, seen: direction === 'out' || r.seenAt !== null, sharedAt: r.sharedAt })),
  };
}

/** One shared report, for the person who sent it or the person it was sent to. Opening it marks it as seen. */
export async function getShare(userId: string, shareId: string) {
  const [share] = await db
    .select()
    .from(reportShares)
    .where(and(eq(reportShares.id, shareId), or(eq(reportShares.fromUserId, userId), eq(reportShares.toUserId, userId))))
    .limit(1);
  if (!share) throw new AppError(404, 'NOT_FOUND', 'This report is no longer shared');
  if (share.toUserId === userId && share.seenAt === null) {
    await db.update(reportShares).set({ seenAt: new Date() }).where(eq(reportShares.id, shareId));
  }
  const [from, to] = await Promise.all([person(share.fromUserId), person(share.toUserId)]);
  return {
    id: share.id,
    date: share.reportDate,
    auto: share.auto,
    sharedAt: share.createdAt,
    from: toPerson(from),
    to: toPerson(to),
    isMine: share.fromUserId === userId,
    report: share.report,
  };
}

/** The sender takes a report back; the receiver removes it from their list. Either way it is gone for both. */
export async function deleteShare(userId: string, shareId: string) {
  const [deleted] = await db
    .delete(reportShares)
    .where(and(eq(reportShares.id, shareId), or(eq(reportShares.fromUserId, userId), eq(reportShares.toUserId, userId))))
    .returning({ id: reportShares.id });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'This report is no longer shared');
  return deleted;
}
