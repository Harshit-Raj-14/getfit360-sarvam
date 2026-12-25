import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, id, idParams } from '../schemas';
import { deleteShare, getShare, listPeople, listWith, shareReport, shareSummary } from '../services/shareService';

// Sharing a day's report with another user. (Dietitians and their clients: dietitianRoutes.ts.)

const direction = z.enum(['in', 'out']).default('in');
// Any text: a username that does not exist is answered with its own message, not a format error.
const name = z.string().trim().min(1).max(60);

const router = Router();
router.use(requireAuth());

router.post('/', async (req, res) => {
  const { username, date } = parse(z.object({ username: name, date: day.optional() }), req.body);
  res.status(201).json({ data: await shareReport(authContext(req).user.id, username, date) });
});

// What the badge on the profile button shows.
router.get('/summary', async (req, res) => {
  res.json({ data: await shareSummary(authContext(req).user.id) });
});

router.get('/people', async (req, res) => {
  const { direction: dir } = parse(z.object({ direction }), req.query);
  res.json({ data: await listPeople(authContext(req).user.id, dir) });
});

router.get('/with/:id', async (req, res) => {
  const { id: otherId } = parse(idParams, req.params);
  const { direction: dir } = parse(z.object({ direction }), req.query);
  res.json({ data: await listWith(authContext(req).user.id, otherId, dir) });
});

// One shared report. Kept last so "summary", "people" and the rest are not read as ids.
router.get('/:id', async (req, res) => {
  const { id: shareId } = parse(z.object({ id }), req.params);
  res.json({ data: await getShare(authContext(req).user.id, shareId) });
});

router.delete('/:id', async (req, res) => {
  const { id: shareId } = parse(z.object({ id }), req.params);
  res.json({ data: await deleteShare(authContext(req).user.id, shareId) });
});

export default router;
