import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { getFeatures, getPicks } from '../services/pickService';

const router = Router();
router.use(requireAuth());

// Meal of the day and product of the day for the user's own calendar day.
router.get('/today', async (req, res) => {
  const { date } = parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD') }), req.query);
  res.json({ data: await getPicks(authContext(req).user.id, date) });
});

// Which switchable parts of the app are on.
router.get('/features', async (_req, res) => {
  res.json({ data: await getFeatures() });
});

export default router;
