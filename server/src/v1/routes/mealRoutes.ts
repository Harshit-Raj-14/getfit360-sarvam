import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { day, id, idParams, inputMethod, mealType, nutrientFields } from '../schemas';
import {
  createMeal,
  deleteMeal,
  getMeal,
  listFavoriteMeals,
  listMealsForDay,
  listRecentMeals,
  relogMeal,
  setMealFavorite,
  updateMeal,
} from '../services/mealService';

const MAX_ITEMS_PER_MEAL = 50;

const itemSchema = z.object({
  foodId: id.nullish(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive().max(100000),
  unit: z.string().trim().min(1).max(50),
  grams: z.number().positive().max(100000).nullish(),
  ...nutrientFields,
  confidence: z.number().min(0).max(1).nullish(),
});

const items = z.array(itemSchema).min(1).max(MAX_ITEMS_PER_MEAL);

const details = {
  title: z.string().trim().max(200).nullish(),
  remarks: z.string().trim().max(1000).nullish(),
  photoPath: z.string().max(500).nullish(),
};

const createSchema = z.object({
  mealType,
  logDate: day.optional(),
  loggedAt: z.coerce.date().optional(),
  inputMethod,
  ...details,
  aiAnalysisId: id.nullish(),
  mealPlanItemId: id.nullish(),
  items,
});

const updateSchema = z.object({ mealType, logDate: day, ...details, items }).partial();

const relogSchema = z.object({ logDate: day.optional(), mealType: mealType.optional() });

const listSchema = z.object({ date: day.optional() });

const router = Router();
router.use(requireAuth());

router.post('/', async (req, res) => {
  const input = parse(createSchema, req.body);
  res.status(201).json({ data: await createMeal(authContext(req).user.id, input) });
});

router.get('/', async (req, res) => {
  const { date } = parse(listSchema, req.query);
  res.json({ data: await listMealsForDay(authContext(req).user.id, date) });
});

router.get('/recent', async (req, res) => {
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(30).default(10) }), req.query);
  res.json({ data: await listRecentMeals(authContext(req).user.id, limit) });
});

router.get('/favorites', async (req, res) => {
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(30).default(12) }), req.query);
  res.json({ data: await listFavoriteMeals(authContext(req).user.id, limit) });
});

router.get('/:id', async (req, res) => {
  const { id: mealId } = parse(idParams, req.params);
  res.json({ data: await getMeal(authContext(req).user.id, mealId) });
});

router.patch('/:id', async (req, res) => {
  const { id: mealId } = parse(idParams, req.params);
  const update = parse(updateSchema, req.body);
  res.json({ data: await updateMeal(authContext(req).user.id, mealId, update) });
});

router.delete('/:id', async (req, res) => {
  const { id: mealId } = parse(idParams, req.params);
  await deleteMeal(authContext(req).user.id, mealId);
  res.json({ data: { deleted: true } });
});

router.put('/:id/favorite', async (req, res) => {
  const { id: mealId } = parse(idParams, req.params);
  res.json({ data: await setMealFavorite(authContext(req).user.id, mealId, true) });
});

router.delete('/:id/favorite', async (req, res) => {
  const { id: mealId } = parse(idParams, req.params);
  res.json({ data: await setMealFavorite(authContext(req).user.id, mealId, false) });
});

router.post('/:id/relog', async (req, res) => {
  const { id: mealId } = parse(idParams, req.params);
  const opts = parse(relogSchema, req.body);
  res.status(201).json({ data: await relogMeal(authContext(req).user.id, mealId, opts) });
});

export default router;
