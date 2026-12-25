import { createHash, randomBytes } from 'crypto';
import { and, desc, eq, gte, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { db } from '../../db/client';
import { otpCodes, profiles, sessions, users } from '../../db/schema';
import { properties } from '../../lib/properties';
import { AppError } from '../../lib/errors';
import { AccountState, canReactivate, isLoginBlocked } from '../../lib/userStatus';
import { accountStateFrom, forgetSession, getAccountState, revokeAllSessions } from './accountService';
import { recordAuthEvent, RequestMeta } from './authEvents';
import { signAccessToken } from './jwtService';
import type { User } from './userService';

export type LoginMethod = (typeof sessions.method.enumValues)[number];

export interface AuthPayload {
  accessToken: string;
  refreshToken: string;
  tokenType: 'bearer';
  expiresIn: number;
  expiresAt: number | null;
  user: {
    id: string;
    email: string | null;
    phone: string | null;
    status: 'active' | 'suspended';
    canReactivate: boolean;
    onboardingCompleted: boolean;
  };
}

// A refresh token is a long random string. Only its hash is stored, so a copy of the
// database cannot be used to sign in as anyone.
const newRefreshToken = () => randomBytes(48).toString('base64url');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const DAY_MS = 24 * 60 * 60 * 1000;
/** When a session used now would end if never used again; null = it does not. */
const idleDeadline = async () => {
  const { SESSION_IDLE_DAYS: days } = await properties();
  return days > 0 ? new Date(Date.now() + days * DAY_MS) : null;
};

const expired = () => new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session has expired. Sign in again');

/**
 * Applies the account-status rules and shapes what the app receives. Shared by every way
 * of getting tokens (code, Google, refresh). `known` is the account state when the caller
 * has just read it.
 */
async function payloadFor(user: User, sessionId: string, refreshToken: string, known?: AccountState): Promise<AuthPayload> {
  const state = known ?? (await getAccountState(user.id, { fresh: true }));
  const access = await signAccessToken({ id: user.id, email: user.email, phone: user.phone, sessionId });
  return {
    accessToken: access.token,
    refreshToken,
    tokenType: 'bearer',
    expiresIn: access.expiresIn,
    expiresAt: access.expiresAt,
    user: {
      id: user.id,
      email: user.email,
      phone: user.phone,
      status: state.status,
      canReactivate: canReactivate(state),
      onboardingCompleted: state.onboardingCompleted,
    },
  };
}

async function assertMayLogin(userId: string, known?: AccountState): Promise<AccountState> {
  const state = known ?? (await getAccountState(userId, { fresh: true }));
  if (isLoginBlocked(state)) {
    await revokeAllSessions(userId, 'login_blocked');
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Contact support', {
      canReactivate: false,
    });
  }
  return state;
}

/** Last step of every sign-in: opens a session for this app install and returns its tokens. */
export async function createSession(
  user: User,
  method: LoginMethod,
  meta: RequestMeta,
  created = false,
): Promise<AuthPayload> {
  const state = await assertMayLogin(user.id);

  const refreshToken = newRefreshToken();
  const now = new Date();
  const [session] = await db
    .insert(sessions)
    .values({
      userId: user.id,
      method,
      refreshTokenHash: hashToken(refreshToken),
      ip: meta.ip,
      lastIp: meta.ip,
      userAgent: meta.userAgent,
      platform: meta.device?.platform,
      deviceModel: meta.device?.model,
      appVersion: meta.device?.appVersion,
      expiresAt: await idleDeadline(),
    })
    .returning({ id: sessions.id });

  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id));
  await recordAuthEvent({ type: created ? 'signup' : 'login', userId: user.id, sessionId: session.id, method, meta });

  return payloadFor(user, session.id, refreshToken, state);
}

/**
 * Trades a refresh token for new tokens. The refresh token changes every time (rotation);
 * the one before it stays valid until the new one is used, so an answer lost on a bad
 * connection can simply be asked for again.
 */
export async function refreshSession(refreshToken: string, meta: RequestMeta): Promise<AuthPayload> {
  const presented = hashToken(refreshToken);
  const next = newRefreshToken();
  const now = new Date();
  const presentedHere = or(eq(sessions.refreshTokenHash, presented), eq(sessions.previousTokenHash, presented));

  // One statement finds the session, checks that it is still open and rotates it. The row is
  // locked while it runs, so two refreshes of one session cannot both rotate the same state.
  const [session] = await db
    .update(sessions)
    .set({
      refreshTokenHash: hashToken(next),
      // Presenting the older token means the newer one never arrived: it is dropped.
      previousTokenHash: presented,
      lastUsedAt: now,
      lastIp: meta.ip,
      // Left as they were when the request does not say.
      ...(meta.userAgent != null ? { userAgent: meta.userAgent } : {}),
      ...(meta.device?.appVersion != null ? { appVersion: meta.device.appVersion } : {}),
      expiresAt: await idleDeadline(),
    })
    .where(and(presentedHere, isNull(sessions.revokedAt), or(isNull(sessions.expiresAt), gte(sessions.expiresAt, now))))
    .returning({ id: sessions.id, userId: sessions.userId });

  if (!session) {
    // A session past its idle deadline is closed for good, with the reason kept.
    await db
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'expired' })
      .where(and(presentedHere, isNull(sessions.revokedAt), lt(sessions.expiresAt, now)));
    await recordAuthEvent({ type: 'refresh_rejected', meta });
    throw expired();
  }

  // The user and their account state come back together, read once.
  const [found] = await db
    .select({
      user: users,
      status: profiles.status,
      suspendedBy: profiles.suspendedBy,
      onboardingCompletedAt: profiles.onboardingCompletedAt,
      timezone: profiles.timezone,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.id, users.id))
    .where(eq(users.id, session.userId))
    .limit(1);
  if (!found) throw expired();

  const { user, status, suspendedBy, onboardingCompletedAt, timezone } = found;
  const state = accountStateFrom(user.id, status === null || timezone === null ? undefined : { status, suspendedBy, onboardingCompletedAt, timezone });
  await assertMayLogin(user.id, state);
  return payloadFor(user, session.id, next, state);
}

/** Ends one session of the user's; their other devices stay signed in. False if it was not theirs or already ended. */
export async function endSession(userId: string, sessionId: string, reason: string, meta: RequestMeta): Promise<boolean> {
  const ended = await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  forgetSession(sessionId);
  if (ended.length) await recordAuthEvent({ type: 'logout', userId, sessionId, meta, detail: { reason } });
  return ended.length > 0;
}

/** Ends this session only; other devices stay signed in. */
export async function logout(userId: string, sessionId: string, meta: RequestMeta) {
  await endSession(userId, sessionId, 'logout', meta);
}

export interface DeviceSession {
  id: string;
  /** The session this request came from. */
  current: boolean;
  method: LoginMethod;
  platform: string | null;
  deviceModel: string | null;
  appVersion: string | null;
  signedInAt: Date;
  lastUsedAt: Date;
}

/** Where the user is signed in right now, this device first, then the most recently used. */
export async function listSessions(userId: string, currentSessionId: string): Promise<DeviceSession[]> {
  const rows = await db
    .select({
      id: sessions.id,
      method: sessions.method,
      platform: sessions.platform,
      deviceModel: sessions.deviceModel,
      appVersion: sessions.appVersion,
      signedInAt: sessions.createdAt,
      lastUsedAt: sessions.lastUsedAt,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .orderBy(desc(sessions.lastUsedAt));
  return rows
    .map(r => ({ ...r, current: r.id === currentSessionId }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Signs the user out everywhere except the device asking. Returns how many were ended. */
export function endOtherSessions(userId: string, currentSessionId: string): Promise<number> {
  return revokeAllSessions(userId, 'signed_out_remotely', currentSessionId);
}

/**
 * Housekeeping. Codes are useless minutes after they are made; ended sessions are kept for
 * a while as a record, then removed. Live sessions and the event history are never touched.
 */
export async function purgeOldAuthData() {
  await db.delete(otpCodes).where(lt(otpCodes.createdAt, new Date(Date.now() - 30 * DAY_MS)));
  await db
    .delete(sessions)
    .where(and(isNotNull(sessions.revokedAt), lt(sessions.revokedAt, new Date(Date.now() - 180 * DAY_MS))));
}
