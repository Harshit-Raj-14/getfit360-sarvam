import { Router } from 'express';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { z } from 'zod';
import { day, goalSchema } from '../schemas';
import { getProgress } from '../services/progressService';
import { getCurrentGoal, listGoals, setGoal, suggestTargets } from '../services/goalService';

const router = Router();
router.use(requireAuth());

router.get('/current', async (req, res) => {
  res.json({ data: await getCurrentGoal(authContext(req).user.id) });
});

// Day-by-day goal tracking and streaks; defaults to the current month so far.
router.get('/progress', async (req, res) => {
  const range = parse(z.object({ from: day.optional(), to: day.optional() }), req.query);
  res.json({ data: await getProgress(authContext(req).user.id, range) });
});

router.get('/', async (req, res) => {
  res.json({ data: await listGoals(authContext(req).user.id) });
});

router.post('/', async (req, res) => {
  const input = parse(goalSchema, req.body);
  res.status(201).json({ data: await setGoal(authContext(req).user.id, input) });
});

// Suggested targets for a goal, without saving anything.
router.post('/calculate', async (req, res) => {
  const input = parse(goalSchema, req.body);
  const { calculated } = await suggestTargets(authContext(req).user.id, input);
  res.json({ data: calculated });
});

export default router;
