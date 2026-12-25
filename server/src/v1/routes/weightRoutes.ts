import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, weightKg } from '../schemas';
import { listWeights, logWeight } from '../services/weightService';

const logSchema = z.object({
  weightKg,
  loggedOn: day.optional(),
  remarks: z.string().trim().max(500).nullish(),
});

const rangeSchema = z.object({ from: day.optional(), to: day.optional() });

const router = Router();
router.use(requireAuth());

router.post('/', async (req, res) => {
  const input = parse(logSchema, req.body);
  res.json({ data: await logWeight(authContext(req).user.id, input) });
});

router.get('/', async (req, res) => {
  const range = parse(rangeSchema, req.query);
  res.json({ data: await listWeights(authContext(req).user.id, range) });
});

export default router;
