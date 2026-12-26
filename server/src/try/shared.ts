import rateLimit from 'express-rate-limit';
import { createSarvamProvider } from '../ai/providers/sarvamProvider';
import { env } from '../lib/env';
import { AppError } from '../lib/errors';

// Every request costs money, so both one visitor and everyone together are limited.
const PER_VISITOR_AN_HOUR = 30;
const EVERYONE_A_DAY = 600;

const tooMany = () => {
  throw new AppError(429, 'RATE_LIMITED', 'That is a lot of meals! Please try again later');
};
const limit = (windowMs: number, most: number, shared: boolean) =>
  rateLimit({ windowMs, limit: most, standardHeaders: 'draft-7', legacyHeaders: false, handler: tooMany, ...(shared && { keyGenerator: () => 'everyone' }) });

/** One allowance for the "Try it" page and the guest app together. */
export const tryLimits = [limit(60 * 60_000, PER_VISITOR_AN_HOUR, false), limit(24 * 60 * 60_000, EVERYONE_A_DAY, true)];

export function sarvam() {
  if (!env.SARVAM_API_KEY) throw new AppError(503, 'AI_NOT_CONFIGURED', 'Sarvam is not set up on this server');
  return createSarvamProvider({ apiKey: env.SARVAM_API_KEY, model: 'sarvam-105b-conversations', timeoutMs: 20_000 });
}
