import { Request, Router } from 'express';
import { z } from 'zod';
import { env, isDev } from '../../lib/env';
import { AppError } from '../../lib/errors';
import { parse } from '../../lib/validation';
import { authContext, requireAuth } from '../middleware/authMiddleware';
import { authLimiter, otpSendLimiter, sessionLimiter } from '../middleware/rateLimit';
import { reactivateAccount, suspendAccount } from '../services/accountService';
import type { RequestMeta } from '../services/authEvents';
import { signInWithApple } from '../services/appleService';
import { signInWithGoogle } from '../services/googleService';
import { canDeliver, OTP_LENGTH, sendLinkOtp, sendOtp, verifyLinkOtp, verifyOtp } from '../services/otpService';
import { meOf } from '../services/userService';
import { endOtherSessions, endSession, listSessions, logout, refreshSession } from '../services/sessionService';

const email = z.string().trim().toLowerCase().pipe(z.email('Invalid email address'));
const phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be in international format, e.g. +919876543210');
const otpToken = z.string().trim().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Code must be ${OTP_LENGTH} digits`);

// What the app says about the phone it runs on; kept with the session.
const device = z
  .object({
    platform: z.enum(['ios', 'android', 'web']).optional(),
    model: z.string().trim().max(100).optional(),
    appVersion: z.string().trim().max(30).optional(),
  })
  .optional();

// The Android app's signature: the text message must end with it for the app to read the code.
const appHash = z.string().regex(/^[A-Za-z0-9+/]{11}$/).optional();

// The app's own address for its code screen, so the email can open the app with the code in
// place. Only the app's own scheme is accepted (and Expo Go's while developing): this ends
// up as a link in an email, and must never be made to point anywhere else.
const APP_URL = isDev ? /^(getfit360|exp):\/\/[\w.\-:/]{1,200}$/ : /^getfit360:\/\/[\w.\-:/]{1,200}$/;
const returnUrl = z.string().regex(APP_URL).optional();

const sendOtpSchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('email'), email, returnUrl }),
  z.object({ channel: z.literal('phone'), phone, appHash }),
]);

const verifyOtpSchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('email'), email, token: otpToken, device }),
  z.object({ channel: z.literal('phone'), phone, token: otpToken, device }),
]);

const googleSchema = z.object({
  idToken: z.string().min(1),
  nonce: z.string().min(1).optional(),
  device,
});

const appleSchema = z.object({
  identityToken: z.string().min(1),
  nonce: z.string().min(1).max(200).optional(),
  // Apple hands the name to the app only on the first sign-in; used to pre-fill a new profile.
  fullName: z.string().trim().max(120).optional(),
  device,
});

const sessionIdSchema = z.object({ id: z.uuid() });

const refreshSchema = z.object({ refreshToken: z.string().min(1).max(500), device });

const suspendSchema = z.object({ reason: z.string().trim().max(500).optional() });

type AuthMethod = (typeof env.AUTH_METHODS)[number];

/**
 * Sign-in methods are switched on and off with AUTH_METHODS, without code changes. A method
 * is offered only when it can actually work: codes need a sender, Google needs its client IDs.
 */
function isEnabled(method: AuthMethod): boolean {
  if (!env.AUTH_METHODS.includes(method)) return false;
  if (method === 'google') return env.GOOGLE_CLIENT_IDS.length > 0;
  if (method === 'apple') return env.APPLE_CLIENT_IDS.length > 0;
  return canDeliver(method);
}

function assertEnabled(method: AuthMethod) {
  if (!isEnabled(method)) {
    throw new AppError(403, 'AUTH_METHOD_DISABLED', 'This sign-in method is not available');
  }
}

const appOf = (target: { appHash?: string; returnUrl?: string }) => ({ hash: target.appHash, url: target.returnUrl });

function metaOf(req: Request, device?: RequestMeta['device']): RequestMeta {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null, device };
}

const router = Router();
// Signing in is limited tightly; what a signed-in app does on its own, loosely.
const SIGN_IN = ['/otp', '/google', '/apple', '/identity'];
router.use(SIGN_IN, authLimiter);
router.use((req, res, next) => (SIGN_IN.some(p => req.path.startsWith(p)) ? next() : sessionLimiter(req, res, next)));

// Lets the app show only the sign-in options that are switched on.
router.get('/methods', (_req, res) => {
  res.json({ data: { methods: env.AUTH_METHODS.filter(isEnabled) } });
});

router.post('/otp/send', otpSendLimiter, async (req, res) => {
  const target = parse(sendOtpSchema, req.body);
  assertEnabled(target.channel);
  const timing = await sendOtp(target, metaOf(req), appOf(target));
  res.json({ data: { sent: true, channel: target.channel, ...timing } });
});

router.post('/otp/verify', async (req, res) => {
  const { token, device, ...target } = parse(verifyOtpSchema, req.body);
  assertEnabled(target.channel);
  res.json({ data: await verifyOtp(target, token, metaOf(req, device)) });
});

router.post('/google', async (req, res) => {
  assertEnabled('google');
  const { idToken, nonce, device } = parse(googleSchema, req.body);
  res.json({ data: await signInWithGoogle(idToken, nonce, metaOf(req, device)) });
});

router.post('/apple', async (req, res) => {
  assertEnabled('apple');
  const { identityToken, nonce, fullName, device } = parse(appleSchema, req.body);
  res.json({ data: await signInWithApple(identityToken, nonce, fullName, metaOf(req, device)) });
});

router.post('/refresh', async (req, res) => {
  const { refreshToken, device } = parse(refreshSchema, req.body);
  res.json({ data: await refreshSession(refreshToken, metaOf(req, device)) });
});

router.post('/logout', requireAuth({ allowSuspended: true }), async (req, res) => {
  const { user } = authContext(req);
  await logout(user.id, user.sessionId, metaOf(req));
  res.json({ data: { loggedOut: true } });
});

// Where the account is signed in, and signing those devices out from here.
router.get('/sessions', requireAuth(), async (req, res) => {
  const { user } = authContext(req);
  res.json({ data: await listSessions(user.id, user.sessionId) });
});

router.post('/sessions/revoke-others', requireAuth(), async (req, res) => {
  const { user } = authContext(req);
  res.json({ data: { signedOut: await endOtherSessions(user.id, user.sessionId) } });
});

router.delete('/sessions/:id', requireAuth(), async (req, res) => {
  const { user } = authContext(req);
  const { id } = parse(sessionIdSchema, req.params);
  if (!(await endSession(user.id, id, 'signed_out_remotely', metaOf(req)))) {
    throw new AppError(404, 'NOT_FOUND', 'That device is already signed out');
  }
  res.json({ data: { signedOut: 1 } });
});

router.get('/me', requireAuth(), async (req, res) => {
  const { user, accountState } = authContext(req);
  res.json({ data: await meOf(user, accountState) });
});

// Adding (or changing) the email address or phone number on the signed-in account. The new
// one must be proved with a code first, exactly as at sign-in.
router.post('/identity/otp/send', requireAuth(), otpSendLimiter, async (req, res) => {
  const target = parse(sendOtpSchema, req.body);
  assertEnabled(target.channel);
  // No way back into the app here: the user is signed in and waiting on the screen that asked.
  const timing = await sendLinkOtp(authContext(req).user.id, target, metaOf(req), { hash: appOf(target).hash });
  res.json({ data: { sent: true, channel: target.channel, ...timing } });
});

router.post('/identity/otp/verify', requireAuth(), async (req, res) => {
  const { token, device: _device, ...target } = parse(verifyOtpSchema, req.body);
  assertEnabled(target.channel);
  await verifyLinkOtp(authContext(req).user.id, target, token, metaOf(req));
  res.json({ data: { added: true, channel: target.channel } });
});

// "Delete my account" in the app lands here: the account is suspended, nothing is deleted.
router.post('/account/suspend', requireAuth(), async (req, res) => {
  const { user } = authContext(req);
  const { reason } = parse(suspendSchema, req.body);
  await suspendAccount(user.id, 'user', reason ?? null);
  res.json({ data: { status: 'suspended' } });
});

router.post('/account/reactivate', requireAuth({ allowSuspended: true }), async (req, res) => {
  const state = await reactivateAccount(authContext(req).user.id);
  res.json({ data: { status: state.status } });
});

export default router;
