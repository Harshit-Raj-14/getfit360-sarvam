import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, idParams } from '../schemas';
import { deleteExerciseLog, getExerciseDay, logExercise, renameExerciseLog, setPhoneSteps } from '../services/exerciseService';

const MAX_STEPS_A_DAY = 200000;
const MINUTES_IN_A_DAY = 24 * 60;

// The user's own name for one entry, such as "Sunday morning walk". Empty means no name.
const activityTitle = z.string().trim().max(60);
const renameSchema = z.object({ title: activityTitle });

// The app works out calories from the activity, its intensity, the time and the user's
// weight, shows the number and lets the user change it. What they confirm is what is stored.
const logSchema = z.object({
  // An activity key, or the user's own words for something that is not on the app's list.
  activity: z.string().trim().min(1).max(100),
  title: activityTitle.nullish(),
  intensity: z.enum(['light', 'moderate', 'vigorous']).nullish(),
  durationMin: z.number().int().min(1).max(MINUTES_IN_A_DAY).nullish(),
  steps: z.number().int().min(1).max(MAX_STEPS_A_DAY).nullish(),
  caloriesKcal: z.number().min(0).max(20000),
  logDate: day.optional(),
});
// Steps counted by the phone itself. Zero is allowed: it clears the day's entry.
const phoneStepsSchema = z.object({
  steps: z.number().int().min(0).max(MAX_STEPS_A_DAY),
  caloriesKcal: z.number().min(0).max(20000),
  logDate: day.optional(),
});
const daySchema = z.object({ date: day.optional() });

const router = Router();
router.use(requireAuth());

// Every write returns the day's updated summary, so the app can redraw without a second call.
router.get('/', async (req, res) => {
  const { date } = parse(daySchema, req.query);
  res.json({ data: await getExerciseDay(authContext(req).user.id, date) });
});

router.post('/', async (req, res) => {
  const input = parse(logSchema, req.body);
  res.status(201).json({ data: await logExercise(authContext(req).user.id, input) });
});

router.put('/steps', async (req, res) => {
  const input = parse(phoneStepsSchema, req.body);
  res.json({ data: await setPhoneSteps(authContext(req).user.id, input) });
});

router.patch('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  const { title } = parse(renameSchema, req.body);
  res.json({ data: await renameExerciseLog(authContext(req).user.id, id, title) });
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await deleteExerciseLog(authContext(req).user.id, id) });
});

export default router;
