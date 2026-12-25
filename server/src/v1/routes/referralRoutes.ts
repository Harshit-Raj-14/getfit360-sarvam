import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { referralLimiter } from '../../auth/middleware/rateLimit';
import { REFERRAL_SOURCES } from '../../lib/referral';
import { parse } from '../../lib/validation';
import { lookupCode, myCode, redeemCode, rotateCode } from '../services/referralService';

// Dietitian referral codes. /mine is the dietitian's own code; /codes/:code and /redeem are
// for the client entering one. Looking codes up is rate limited so they cannot be guessed.

// Any spelling the client might type ("priya 7k3q"); the service puts it in the stored form.
const code = z.string().trim().min(1, 'Enter the code').max(40);

const router = Router();
router.use(requireAuth());

router.get('/mine', async (req, res) => {
  res.json({ data: await myCode(authContext(req).user.id) });
});

router.post('/mine/rotate', async (req, res) => {
  res.status(201).json({ data: await rotateCode(authContext(req).user.id) });
});

router.get('/codes/:code', referralLimiter, async (req, res) => {
  const params = parse(z.object({ code }), req.params);
  res.json({ data: await lookupCode(authContext(req).user.id, params.code) });
});

router.post('/redeem', referralLimiter, async (req, res) => {
  const input = parse(z.object({ code, source: z.enum(REFERRAL_SOURCES).default('profile') }), req.body);
  res.json({ data: await redeemCode(authContext(req).user.id, input.code, input.source) });
});

export default router;
