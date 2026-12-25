import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { otpCodes, users } from '../../db/schema';
import { env, isProd } from '../../lib/env';
import { properties } from '../../lib/properties';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { mailConfigured, sendMail } from '../../lib/mailer';
import { sendSms, smsConfigured } from '../../lib/sms';
import { otpEmail, OtpPurpose, otpSms } from '../templates/otpMessages';
import { signInDetailsChanged } from '../templates/securityMessages';
import { testCodeFor } from '../testAccounts';
import { recordAuthEvent, RequestMeta } from './authEvents';
import { AuthPayload, createSession } from './sessionService';
import { userForVerifiedEmail, userForVerifiedPhone } from './userService';

export type OtpTarget = { channel: 'email'; email: string } | { channel: 'phone'; phone: string };

export const OTP_LENGTH = 4;

const addressOf = (target: OtpTarget) => (target.channel === 'email' ? target.email : target.phone);

/**
 * A code asked for by a signed-in user belongs to that user (for a client code, the dietitian
 * who asked); a sign-in code belongs to no one yet.
 */
interface Use {
  purpose: OtpPurpose;
  userId: string | null;
}
const LOGIN: Use = { purpose: 'login', userId: null };

/** What the app said about itself when asking for a code, so the message can lead straight back into it. */
export interface AppLinks {
  /** The Android app's signature: a text message ending with it is read by the app. */
  hash?: string;
  /** The app's own address for its code screen: the email's button opens it with the code filled in. */
  url?: string;
  /** Client codes: the name of the dietitian who asked, for the email to say. */
  askedBy?: string;
}

/**
 * A short code is easy to guess from its plain hash, so the hash is keyed with a server
 * secret and tied to the address it was sent to and to what it is for.
 */
function hashCode(target: OtpTarget, use: Use, code: string): Buffer {
  return createHmac('sha256', `otp:${env.AUTH_JWT_SECRET}`)
    .update(`${use.purpose}:${use.userId ?? ''}:${target.channel}:${addressOf(target)}:${code}`)
    .digest();
}

/** Outside production a channel with no sender set up writes its codes to the server log. */
export function canDeliver(channel: OtpTarget['channel']): boolean {
  return (channel === 'email' ? mailConfigured() : smsConfigured()) || !isProd;
}

async function deliver(target: OtpTarget, purpose: OtpPurpose, code: string, app: AppLinks) {
  if (target.channel === 'email' && mailConfigured()) {
    try {
      await sendMail({ to: target.email, ...otpEmail({ code, purpose, to: target.email, appUrl: app.url, askedBy: app.askedBy }) });
    } catch (err) {
      logger.error({ err }, 'Code email was not sent');
      throw new AppError(502, 'OTP_DELIVERY_FAILED', 'Could not send the code. Try again later');
    }
    return;
  }
  if (target.channel === 'phone' && smsConfigured()) return sendSms({ to: target.phone, body: otpSms({ code, purpose, appHash: app.hash }) });

  if (isProd) throw new AppError(503, 'OTP_DELIVERY_NOT_CONFIGURED', 'This sign-in method is not available');
  logger.warn({ to: addressOf(target), code }, `No ${target.channel === 'email' ? 'email' : 'SMS'} sender is set up: code written to the log`);
}

/** Makes a code, stores its hash, retires the codes before it and sends it. */
async function issueCode(target: OtpTarget, use: Use, meta: RequestMeta, app: AppLinks = {}) {
  const p = await properties();
  // TODO(remove before launch): a test account's code is always the fixed one, so nothing is
  // made, stored or sent, and no limit applies. redeemCode checks it the same way.
  if (target.channel === 'email' && testCodeFor(target.email)) return { expiresInSec: p.OTP_TTL_MIN * 60, resendAfterSec: 0 };

  const address = addressOf(target);
  const now = Date.now();

  // Limits count every code sent to the address, whatever it was for: they protect the
  // person who owns it from being flooded, and us from the cost.
  const recent = await db
    .select({ createdAt: otpCodes.createdAt })
    .from(otpCodes)
    .where(and(eq(otpCodes.target, address), gt(otpCodes.createdAt, new Date(now - 60 * 60 * 1000))))
    .orderBy(desc(otpCodes.createdAt));

  const waitSec = recent[0] ? p.OTP_RESEND_COOLDOWN_SEC - Math.floor((now - recent[0].createdAt.getTime()) / 1000) : 0;
  if (waitSec > 0) {
    throw new AppError(429, 'OTP_COOLDOWN', `Please wait ${waitSec} seconds before asking for another code`, {
      retryAfterSec: waitSec,
    });
  }
  if (recent.length >= p.OTP_MAX_PER_HOUR) {
    const retryAfterSec = Math.max(1, Math.ceil((recent.at(-1)!.createdAt.getTime() + 60 * 60 * 1000 - now) / 1000));
    throw new AppError(429, 'OTP_LIMIT', 'Too many codes requested. Try again in a while', { retryAfterSec });
  }

  const code = randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, '0');

  // Only the newest code works: asking again retires the ones before it.
  const [row] = await db.transaction(async tx => {
    await tx
      .update(otpCodes)
      .set({ consumedAt: new Date() })
      .where(and(eq(otpCodes.target, address), eq(otpCodes.purpose, use.purpose), isNull(otpCodes.consumedAt)));
    return tx
      .insert(otpCodes)
      .values({
        channel: target.channel,
        target: address,
        purpose: use.purpose,
        userId: use.userId,
        codeHash: hashCode(target, use, code).toString('hex'),
        expiresAt: new Date(now + p.OTP_TTL_MIN * 60_000),
        ip: meta.ip,
      })
      .returning({ id: otpCodes.id });
  });

  try {
    await deliver(target, use.purpose, code, app);
  } catch (err) {
    // A code nobody received must not count against the user's cooldown.
    await db.delete(otpCodes).where(eq(otpCodes.id, row.id));
    throw err;
  }
  await recordAuthEvent({
    type: 'otp_sent',
    userId: use.userId,
    method: target.channel,
    target: address,
    meta,
    detail: { purpose: use.purpose },
  });

  return { expiresInSec: p.OTP_TTL_MIN * 60, resendAfterSec: p.OTP_RESEND_COOLDOWN_SEC };
}

const invalid = (details?: Record<string, unknown>) =>
  new AppError(401, 'INVALID_OTP', 'That code is not right, or it has expired', details);

/** Throws unless `code` is the live code for this address and use. A code passes once. */
async function redeemCode(target: OtpTarget, use: Use, code: string, meta: RequestMeta) {
  // TODO(remove before launch): a test account's fixed code is checked as it is; nothing was stored.
  const testCode = target.channel === 'email' ? testCodeFor(target.email) : null;
  if (testCode) {
    if (code !== testCode) throw invalid();
    return;
  }

  const address = addressOf(target);

  const [latest] = await db
    .select()
    .from(otpCodes)
    .where(
      and(
        eq(otpCodes.target, address),
        eq(otpCodes.channel, target.channel),
        eq(otpCodes.purpose, use.purpose),
        use.userId ? eq(otpCodes.userId, use.userId) : isNull(otpCodes.userId),
        isNull(otpCodes.consumedAt),
        gt(otpCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!latest) throw new AppError(401, 'INVALID_OTP', 'This code has expired. Ask for a new one', { expired: true });

  // Count the guess before checking it, in one statement, so parallel guesses cannot
  // slip past the limit.
  const maxAttempts = (await properties()).OTP_MAX_ATTEMPTS;
  const [counted] = await db
    .update(otpCodes)
    .set({ attempts: sql`${otpCodes.attempts} + 1` })
    .where(and(eq(otpCodes.id, latest.id), isNull(otpCodes.consumedAt), lt(otpCodes.attempts, maxAttempts)))
    .returning({ attempts: otpCodes.attempts });
  if (!counted) {
    throw new AppError(401, 'INVALID_OTP', 'Too many wrong attempts. Ask for a new code', { attemptsLeft: 0 });
  }

  const matches = timingSafeEqual(hashCode(target, use, code), Buffer.from(latest.codeHash, 'hex'));
  if (!matches) {
    const attemptsLeft = maxAttempts - counted.attempts;
    await recordAuthEvent({
      type: 'otp_failed',
      userId: use.userId,
      method: target.channel,
      target: address,
      meta,
      detail: { purpose: use.purpose, attemptsLeft },
    });
    if (attemptsLeft === 0) {
      throw new AppError(401, 'INVALID_OTP', 'Too many wrong attempts. Ask for a new code', { attemptsLeft: 0 });
    }
    throw invalid({ attemptsLeft });
  }

  // A code works once, even if two requests arrive with it together.
  const [used] = await db
    .update(otpCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpCodes.id, latest.id), isNull(otpCodes.consumedAt)))
    .returning({ id: otpCodes.id });
  if (!used) throw invalid();
}

// ───────────── Signing in ─────────────

/**
 * Sends a sign-in code. New and returning users are treated the same, so the answer does
 * not reveal whether an account exists; the account is created when the code is verified.
 */
export function sendOtp(target: OtpTarget, meta: RequestMeta, app: AppLinks = {}) {
  return issueCode(target, LOGIN, meta, app);
}

export async function verifyOtp(target: OtpTarget, code: string, meta: RequestMeta): Promise<AuthPayload> {
  await redeemCode(target, LOGIN, code, meta);
  const { user, created } =
    target.channel === 'email' ? await userForVerifiedEmail(target.email) : await userForVerifiedPhone(target.phone);
  return createSession(user, target.channel, meta, created);
}

// ───────────── Adding an email or phone number to an account ─────────────

const column = (target: OtpTarget) => (target.channel === 'email' ? users.email : users.phone);

async function assertFree(userId: string, target: OtpTarget) {
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(column(target), addressOf(target)))
    .limit(1);
  if (!owner) return;
  if (owner.id === userId) {
    throw new AppError(409, 'IDENTITY_UNCHANGED', `This is already your ${target.channel === 'email' ? 'email address' : 'phone number'}`);
  }
  throw new AppError(
    409,
    'IDENTITY_TAKEN',
    `This ${target.channel === 'email' ? 'email address' : 'phone number'} is already used by another account`,
  );
}

/** Sends a code to an email / phone number the signed-in user wants on their account. */
export async function sendLinkOtp(userId: string, target: OtpTarget, meta: RequestMeta, app: AppLinks = {}) {
  await assertFree(userId, target);
  return issueCode(target, { purpose: 'link', userId }, meta, app);
}

/** Puts the email / phone number on the account once its code proves the user owns it. */
export async function verifyLinkOtp(userId: string, target: OtpTarget, code: string, meta: RequestMeta) {
  await redeemCode(target, { purpose: 'link', userId }, code, meta);
  await assertFree(userId, target);
  const [before] = await db.select({ email: users.email, phone: users.phone }).from(users).where(eq(users.id, userId)).limit(1);

  const now = new Date();
  try {
    await db
      .update(users)
      .set(target.channel === 'email' ? { email: target.email, emailVerifiedAt: now } : { phone: target.phone, phoneVerifiedAt: now })
      .where(eq(users.id, userId));
  } catch (err) {
    // Someone else took it between the check and the save.
    if ((err as { code?: string }).code === '23505' || (err as { cause?: { code?: string } }).cause?.code === '23505') {
      throw new AppError(409, 'IDENTITY_TAKEN', 'This is already used by another account');
    }
    throw err;
  }
  await recordAuthEvent({ type: 'identity_added', userId, method: target.channel, target: addressOf(target), meta });
  if (before) await warnOwner(before, target);
}

/**
 * Tells the account's owner, at the email / phone the account had BEFORE the change, that
 * a sign-in detail was added or changed. If it was not them (a stolen or borrowed phone),
 * this is how they find out. Never fails the change itself.
 */
async function warnOwner(before: { email: string | null; phone: string | null }, target: OtpTarget) {
  const notice = signInDetailsChanged({
    channel: target.channel,
    added: addressOf(target),
    replaced: target.channel === 'email' ? before.email : before.phone,
  });
  try {
    if (before.email && mailConfigured()) {
      await sendMail({ to: before.email, subject: notice.subject, text: notice.text, html: notice.html });
    } else if (before.phone && smsConfigured()) {
      await sendSms({ to: before.phone, body: notice.sms });
    } else if (!isProd) {
      logger.warn({ to: before.email ?? before.phone, notice: notice.sms }, 'No sender is set up: security notice written to the log');
    }
  } catch (err) {
    logger.warn({ err }, 'Security notice was not sent');
  }
}

// ───────────── A dietitian adding a client ─────────────

/**
 * Sends a code to the email of someone a dietitian wants as a client. The email says who is
 * asking and what agreeing means; the person reads the code out to the dietitian.
 */
export function sendClientOtp(dietitianId: string, email: string, askedBy: string, meta: RequestMeta) {
  return issueCode({ channel: 'email', email }, { purpose: 'client', userId: dietitianId }, meta, { askedBy });
}

/** Throws unless `code` is the live code this dietitian was given for this email. */
export function redeemClientOtp(dietitianId: string, email: string, code: string, meta: RequestMeta) {
  return redeemCode({ channel: 'email', email }, { purpose: 'client', userId: dietitianId }, code, meta);
}
