import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, idParams } from '../schemas';
import { deleteWaterLog, getWaterDay, logWater } from '../services/waterService';

const logSchema = z.object({ amountMl: z.number().int().min(1).max(5000), logDate: day.optional() });
const daySchema = z.object({ date: day.optional() });

const router = Router();
router.use(requireAuth());

// Every write returns the day's updated summary, so the app can redraw without a second call.
router.get('/', async (req, res) => {
  const { date } = parse(daySchema, req.query);
  res.json({ data: await getWaterDay(authContext(req).user.id, date) });
});

router.post('/', async (req, res) => {
  const input = parse(logSchema, req.body);
  res.status(201).json({ data: await logWater(authContext(req).user.id, input) });
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await deleteWaterLog(authContext(req).user.id, id) });
});

export default router;
