import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { profiles, sessions } from '../../db/schema';
import { propertiesNow } from '../../lib/properties';
import { AppError } from '../../lib/errors';
import { recordAuthEvent } from './authEvents';
import { AccountState, ACTIVE_STATE, canReactivate, SuspendedBy } from '../../lib/userStatus';

// Account state is read on every authenticated request, so it is cached briefly
// per server instance. Suspend/reactivate invalidate the local entry immediately;
// other instances catch up within the TTL. The user's timezone is in the same row and is
// wanted by most requests to work out "today", so it is kept alongside.
const cache = new Map<string, { state: AccountState; timezone: string; expires: number }>();
const MAX_CACHE_ENTRIES = 10_000;

function invalidate(userId: string) {
  cache.delete(userId);
}

/** Call after changing anything getAccountState reports (status, onboarding) or the user's timezone. */
export const invalidateAccountState = invalidate;

/**
 * The user's timezone as last read with their account state, or null when it is not on hand.
 * Every signed-in request reads the account state first, so within one it is.
 */
export function knownTimezone(userId: string): string | null {
  const hit = cache.get(userId);
  return hit && hit.expires > Date.now() ? hit.timezone : null;
}

export async function getAccountState(
  userId: string,
  opts: { fresh?: boolean } = {},
): Promise<AccountState> {
  const hit = cache.get(userId);
  if (!opts.fresh && hit && hit.expires > Date.now()) return hit.state;

  const [row] = await db
    .select({
      status: profiles.status,
      suspendedBy: profiles.suspendedBy,
      onboardingCompletedAt: profiles.onboardingCompletedAt,
      timezone: profiles.timezone,
    })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);

  return accountStateFrom(userId, row);
}

type StateRow = Pick<typeof profiles.$inferSelect, 'status' | 'suspendedBy' | 'onboardingCompletedAt' | 'timezone'>;

/**
 * The account state held in a profile row, kept like one read by getAccountState. For a
 * caller that has just read the row itself, together with something else.
 */
export function accountStateFrom(userId: string, row: StateRow | undefined): AccountState {
  // The profile row is created with the user; a missing row is treated as a brand-new user.
  const state: AccountState = row
    ? {
        status: row.status,
        suspendedBy: row.suspendedBy,
        onboardingCompleted: row.onboardingCompletedAt !== null,
      }
    : ACTIVE_STATE;

  const ttlMs = propertiesNow().ACCOUNT_STATE_CACHE_TTL_SEC * 1000;
  if (ttlMs > 0) {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
    cache.set(userId, { state, timezone: row?.timezone ?? 'UTC', expires: Date.now() + ttlMs });
  }
  return state;
}

// Whether a session is still open is also checked on every authenticated request, so that
// signing out (here or from another device) takes effect at once instead of when the
// access token runs out. Cached like account state: ending a session clears the entry on
// this server instance immediately; other instances catch up within the TTL.
const liveSessions = new Map<string, { live: boolean; expires: number }>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Call after ending a session. */
export function forgetSession(sessionId: string) {
  liveSessions.delete(sessionId);
}

export async function isSessionLive(sessionId: string, userId: string): Promise<boolean> {
  if (!UUID.test(sessionId)) return false;
  const hit = liveSessions.get(sessionId);
  if (hit && hit.expires > Date.now()) return hit.live;

  const [row] = await db
    .select({ revokedAt: sessions.revokedAt })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .limit(1);
  return rememberSession(sessionId, !!row && row.revokedAt === null);
}

function rememberSession(sessionId: string, live: boolean): boolean {
  const ttlMs = propertiesNow().ACCOUNT_STATE_CACHE_TTL_SEC * 1000;
  if (ttlMs > 0) {
    if (liveSessions.size >= MAX_CACHE_ENTRIES) liveSessions.clear();
    liveSessions.set(sessionId, { live, expires: Date.now() + ttlMs });
  }
  return live;
}

/**
 * Both checks made on every signed-in request: is the session still open, and what state is
 * the account in. Each is cached on its own; when neither is on hand they are read in one
 * statement, so a request on a fresh server instance makes one trip to the database, not two.
 */
export async function sessionAndAccountState(sessionId: string, userId: string): Promise<{ live: boolean; state: AccountState }> {
  const now = Date.now();
  const sessionHit = liveSessions.get(sessionId);
  const stateHit = cache.get(userId);
  const haveSession = !UUID.test(sessionId) || (!!sessionHit && sessionHit.expires > now);
  const haveState = !!stateHit && stateHit.expires > now;
  if (haveSession || haveState) {
    const [live, state] = await Promise.all([isSessionLive(sessionId, userId), getAccountState(userId)]);
    return { live, state };
  }

  const [row] = await db
    .select({
      status: profiles.status,
      suspendedBy: profiles.suspendedBy,
      onboardingCompletedAt: profiles.onboardingCompletedAt,
      timezone: profiles.timezone,
      live: sql<boolean>`exists (select 1 from ${sessions} where ${sessions.id} = ${sessionId} and ${sessions.userId} = ${userId} and ${sessions.revokedAt} is null)`,
    })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  // No profile row (it is made with the user, so this is all but unheard of): the session
  // is then checked by itself, and the account counts as a brand-new one.
  if (!row) return { live: await isSessionLive(sessionId, userId), state: accountStateFrom(userId, undefined) };

  const { live, ...stateRow } = row;
  return { live: rememberSession(sessionId, live), state: accountStateFrom(userId, stateRow) };
}

/**
 * Signs the user out of every device (or every device but one): those sessions can no
 * longer be used or refreshed. Returns how many were ended.
 */
export async function revokeAllSessions(userId: string, reason: string, exceptSessionId?: string): Promise<number> {
  const ended = await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        exceptSessionId ? ne(sessions.id, exceptSessionId) : undefined,
      ),
    )
    .returning({ id: sessions.id });
  ended.forEach(s => forgetSession(s.id));
  if (ended.length) await recordAuthEvent({ type: 'sessions_revoked', userId, detail: { reason, count: ended.length } });
  return ended.length;
}

export async function suspendAccount(
  userId: string,
  by: SuspendedBy,
  reason: string | null,
) {
  await db
    .update(profiles)
    .set({ status: 'suspended', suspendedAt: new Date(), suspendedBy: by, suspensionReason: reason })
    .where(eq(profiles.id, userId));

  invalidate(userId);
  await revokeAllSessions(userId, 'suspended');
  if (by === 'user') await recordAuthEvent({ type: 'account_deleted', userId, detail: { reason } });
}

export async function reactivateAccount(userId: string): Promise<AccountState> {
  const state = await getAccountState(userId, { fresh: true });
  if (state.status === 'active') return state;

  if (!canReactivate(state)) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Contact support', {
      canReactivate: false,
    });
  }

  await db
    .update(profiles)
    .set({ status: 'active', suspendedAt: null, suspendedBy: null, suspensionReason: null })
    .where(eq(profiles.id, userId));

  invalidate(userId);
  await recordAuthEvent({ type: 'account_restored', userId });
  return { ...state, status: 'active', suspendedBy: null };
}
