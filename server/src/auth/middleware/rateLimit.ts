import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../../lib/env';
import { properties } from '../../lib/properties';
import { AppError } from '../../lib/errors';
import { testCodeFor } from '../testAccounts';

// In-memory store: limits are per server instance. Move to a shared store
// (Redis) before running more than one instance.

const tooMany = () => {
  throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again later');
};

/** Sign-in attempts (send / verify a code, Google), per IP. */
export const authLimiter = rateLimit({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MIN * 60_000,
  limit: async () => (await properties()).AUTH_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooMany,
});

/**
 * Routes a signed-in app calls by itself (refresh, me, logout), per IP. Much looser than
 * sign-in: many phones share one mobile-network address, and a refused refresh would look
 * to the user like being signed out.
 */
export const sessionLimiter = rateLimit({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MIN * 60_000,
  limit: async () => (await properties()).SESSION_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooMany,
});

/** OTP sends, per email / phone — protects users from code spam and us from SMS cost. */
export const otpSendLimiter = rateLimit({
  windowMs: env.OTP_SEND_RATE_LIMIT_WINDOW_MIN * 60_000,
  limit: async () => (await properties()).OTP_SEND_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // TODO(remove before launch): test accounts are sent nothing, so there is nothing to protect.
  skip: req => testCodeFor(req.body?.email) !== null,
  keyGenerator: req => {
    const target = req.body?.email ?? req.body?.phone;
    return typeof target === 'string' && target.trim() !== ''
      ? `otp:${target.trim().toLowerCase()}`
      : ipKeyGenerator(req.ip ?? '');
  },
  handler: tooMany,
});

/**
 * Map pictures, per signed-in user. Each one is a request to Mapbox that we pay for, so one
 * account cannot run up the bill. Use after requireAuth().
 */
export const mapLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: async () => (await properties()).MAP_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  handler: tooMany,
});

/** Voice, per signed-in user: every recording and spoken answer is a paid Sarvam request. Use after requireAuth(). */
export const voiceLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: async () => (await properties()).VOICE_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => `voice:${req.user?.id ?? ipKeyGenerator(req.ip ?? '')}`,
  handler: tooMany,
});

/** Looking up and using dietitian referral codes, per signed-in user: stops guessing codes. Use after requireAuth(). */
export const referralLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: async () => (await properties()).REFERRAL_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => `referral:${req.user?.id ?? ipKeyGenerator(req.ip ?? '')}`,
  handler: tooMany,
});
