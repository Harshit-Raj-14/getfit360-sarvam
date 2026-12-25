import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day } from '../schemas';
import { getAllTrends, getDay, getTrends, TREND_METRICS, TREND_RANGES, TrendMetric, TrendRange } from '../services/dashboardService';

const daySchema = z.object({ date: day });

const trendsSchema = z.object({
  // "all" answers with every nutrient at once.
  metric: z.enum(['all', ...Object.keys(TREND_METRICS)] as ['all', ...TrendMetric[]]).default('calories'),
  range: z.enum(Object.keys(TREND_RANGES) as [TrendRange, ...TrendRange[]]).default('7d'),
});

const router = Router();
router.use(requireAuth());

router.get('/today', async (req, res) => {
  res.json({ data: await getDay(authContext(req).user.id) });
});

router.get('/day', async (req, res) => {
  const { date } = parse(daySchema, req.query);
  res.json({ data: await getDay(authContext(req).user.id, date) });
});

router.get('/trends', async (req, res) => {
  const { metric, range } = parse(trendsSchema, req.query);
  const userId = authContext(req).user.id;
  res.json({ data: metric === 'all' ? await getAllTrends(userId, range) : await getTrends(userId, metric, range) });
});

export default router;
