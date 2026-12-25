import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, id, idParams, mealType, nutrientFields } from '../schemas';
import {
  activatePlan,
  createPlan,
  deactivatePlan,
  deletePlan,
  getActiveDay,
  getPlan,
  listPlans,
  logActiveMeal,
  logPlan,
  updatePlan,
} from '../services/mealPlanService';

const MAX_PLAN_DAYS = 31;
const MAX_ITEMS_PER_PLAN = 300;
const MAX_COOKING_INSTRUCTIONS = 1000;

const dayIndex = z.number().int().min(1).max(MAX_PLAN_DAYS);

const itemSchema = z.object({
  // Of an item the plan already has, when the plan is being changed: the item keeps it.
  id: id.optional(),
  // How to cook or prepare it. Empty, null or left out: none.
  cookingInstructions: z
    .string()
    .trim()
    .max(MAX_COOKING_INSTRUCTIONS)
    .nullish()
    .transform(v => v || null),
  dayIndex: dayIndex.default(1),
  mealType,
  foodId: id.nullish(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive().max(100000),
  unit: z.string().trim().min(1).max(50),
  grams: z.number().positive().max(100000).nullish(),
  ...nutrientFields,
});

const fields = {
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullish(),
  items: z.array(itemSchema).min(1).max(MAX_ITEMS_PER_PLAN),
};

// Also used by a dietitian working on a client's plans (dietitianRoutes.ts).
export const createSchema = z.object({ ...fields, durationDays: dayIndex.default(1) });
export const updateSchema = z.object({ ...fields, durationDays: dayIndex }).partial();

const logSchema = z.object({
  dayIndex: dayIndex.default(1),
  mealType: mealType.optional(),
  logDate: day.optional(),
});

const router = Router();
router.use(requireAuth());

router.get('/', async (req, res) => {
  res.json({ data: await listPlans(authContext(req).user.id) });
});

router.post('/', async (req, res) => {
  const input = parse(createSchema, req.body);
  res.status(201).json({ data: await createPlan(authContext(req).user.id, input) });
});

// Active plan. These are declared before '/:id' so they are not read as ids.
router.get('/active/today', async (req, res) => {
  const { date } = parse(z.object({ date: day.optional() }), req.query);
  res.json({ data: await getActiveDay(authContext(req).user.id, date) });
});

router.post('/active/deactivate', async (req, res) => {
  await deactivatePlan(authContext(req).user.id);
  res.json({ data: { active: false } });
});

router.post('/items/log', async (req, res) => {
  const opts = parse(z.object({ mealType, logDate: day.optional() }), req.body);
  res.status(201).json({ data: await logActiveMeal(authContext(req).user.id, opts) });
});

router.post('/:id/activate', async (req, res) => {
  const { id: planId } = parse(idParams, req.params);
  res.json({ data: await activatePlan(authContext(req).user.id, planId) });
});

router.get('/:id', async (req, res) => {
  const { id: planId } = parse(idParams, req.params);
  res.json({ data: await getPlan(authContext(req).user.id, planId) });
});

router.patch('/:id', async (req, res) => {
  const { id: planId } = parse(idParams, req.params);
  const update = parse(updateSchema, req.body);
  res.json({ data: await updatePlan(authContext(req).user.id, planId, update) });
});

router.delete('/:id', async (req, res) => {
  const { id: planId } = parse(idParams, req.params);
  await deletePlan(authContext(req).user.id, planId);
  res.json({ data: { deleted: true } });
});

// Quick log: turns the plan's items into meals for today (or the given day).
router.post('/:id/log', async (req, res) => {
  const { id: planId } = parse(idParams, req.params);
  const opts = parse(logSchema, req.body);
  res.status(201).json({ data: await logPlan(authContext(req).user.id, planId, opts) });
});

export default router;
