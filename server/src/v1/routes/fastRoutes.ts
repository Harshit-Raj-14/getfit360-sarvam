import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, idParams } from '../schemas';
import { activeFast, deleteFast, endFast, listFasts, markFastDay, startFast, updateFast } from '../services/fastService';

const moment = z.iso.datetime({ offset: true });
const targetHours = z.number().int().min(1).max(72);

const rangeSchema = z.object({ from: day.optional(), to: day.optional() });
const markSchema = z.object({ kind: z.enum(['full', 'nirjala', 'vrat']), date: day.optional() });
const startSchema = z.object({ targetHours, startedAt: moment.optional() });
const endSchema = z.object({ endedAt: moment.optional() });
const updateSchema = z
  .object({ startedAt: moment.optional(), endedAt: moment.optional(), targetHours: targetHours.optional() })
  .refine(v => Object.keys(v).length > 0, 'Nothing to change');

const router = Router();
router.use(requireAuth());

router.get('/', async (req, res) => {
  const range = parse(rangeSchema, req.query);
  res.json({ data: await listFasts(authContext(req).user.id, range) });
});

// The timed fast going now, or null.
router.get('/active', async (req, res) => {
  res.json({ data: await activeFast(authContext(req).user.id) });
});

// A whole day's fast: full, nirjala or vrat.
router.post('/day', async (req, res) => {
  const input = parse(markSchema, req.body);
  res.status(201).json({ data: await markFastDay(authContext(req).user.id, input) });
});

// A timed (intermittent) fast.
router.post('/start', async (req, res) => {
  const input = parse(startSchema, req.body);
  res.status(201).json({ data: await startFast(authContext(req).user.id, input) });
});

router.post('/:id/end', async (req, res) => {
  const { id } = parse(idParams, req.params);
  const input = parse(endSchema, req.body ?? {});
  res.json({ data: await endFast(authContext(req).user.id, id, input) });
});

router.patch('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  const input = parse(updateSchema, req.body);
  res.json({ data: await updateFast(authContext(req).user.id, id, input) });
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await deleteFast(authContext(req).user.id, id) });
});

export default router;
