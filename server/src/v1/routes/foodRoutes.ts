import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { PRODUCT_CATEGORIES } from '../../lib/productLookup';
import { parse } from '../../lib/validation';
import { idParams, nutrientFields } from '../schemas';
import {
  createFood,
  deleteFood,
  getFood,
  getFoodRating,
  listCategories,
  listFavorites,
  listIdeas,
  listRatings,
  listRecent,
  requestProduct,
  searchFoods,
  setFavorite,
  updateFood,
  contributePhoto,
  hasPendingPhoto,
} from '../services/foodService';
import { scanBarcode } from '../services/aiAnalysisService';

type FoodValues = {
  servingGrams?: number | null;
  caloriesKcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  sugarG?: number | null;
  fiberG?: number | null;
  saturatedFatG?: number | null;
};

/**
 * A food whose numbers cannot all be true: more protein than the serving weighs, more sugar
 * than carbs. Typing mistakes mostly, but they would poison totals, goals and ratings.
 * The app runs the same checks before sending (frontend/src/app/log/food.tsx).
 */
function checkFoodMakesSense(v: FoodValues, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  const macros = (v.proteinG ?? 0) + (v.carbsG ?? 0) + (v.fatG ?? 0);
  if (v.servingGrams != null) {
    if (macros > v.servingGrams + 1) issue('servingGrams', 'Protein, carbs and fat together weigh more than the serving');
    // Pure fat is 9 kcal a gram; nothing has more.
    if (v.caloriesKcal != null && v.caloriesKcal > v.servingGrams * 9 + 5) issue('caloriesKcal', 'Too many calories for a serving of this weight');
  }
  if (v.sugarG != null && v.carbsG != null && v.sugarG > v.carbsG + 0.5) issue('sugarG', 'Sugar cannot be more than the carbs');
  if (v.fiberG != null && v.carbsG != null && v.fiberG > v.carbsG + 0.5) issue('fiberG', 'Fibre cannot be more than the carbs');
  if (v.saturatedFatG != null && v.fatG != null && v.saturatedFatG > v.fatG + 0.5) issue('saturatedFatG', 'Saturated fat cannot be more than the fat');
  // Protein and carbs give 4 kcal a gram and fat 9: the calories cannot be far below that.
  const fromMacros = 4 * ((v.proteinG ?? 0) + (v.carbsG ?? 0)) + 9 * (v.fatG ?? 0);
  if (v.caloriesKcal != null && fromMacros > v.caloriesKcal * 2 + 50) issue('caloriesKcal', 'The calories are too low for this much protein, carbs and fat');
}

const foodFields = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(100).nullish(),
  servingQty: z.number().positive().max(100000).default(1),
  servingUnit: z.string().trim().min(1).max(50),
  servingGrams: z.number().positive().max(100000).nullish(),
  ...nutrientFields,
  // Only used for the health rating.
  saturatedFatG: z.number().min(0).max(2000).nullish(),
  isBeverage: z.boolean().default(false),
});
const foodSchema = foodFields.superRefine(checkFoodMakesSense);

// No defaults on update: a field that is not sent must stay as it is.
const foodUpdateSchema = z
  .object({
    ...foodFields.shape,
    servingQty: z.number().positive().max(100000),
    proteinG: z.number().min(0).max(2000),
    carbsG: z.number().min(0).max(5000),
    fatG: z.number().min(0).max(2000),
    isBeverage: z.boolean(),
  })
  .partial()
  // The fields sent are checked against each other; the app sends them all.
  .superRefine(checkFoodMakesSense);

const searchSchema = z.object({
  search: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const ratingsSchema = z.object({
  search: z.string().max(100).optional(),
  order: z.enum(['best', 'worst']).default('best'),
  kind: z.enum(['all', 'packaged', 'basic']).default('all'),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const ideasSchema = z.object({
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  easy: z.enum(['true', 'false']).default('false').transform(v => v === 'true'),
  diet: z.enum(['vegan', 'veg', 'egg', 'nonveg']).optional(),
});

// EAN-8, UPC-A, EAN-13 and ITF-14 are all digits only.
const barcodeParams = z.object({ code: z.string().regex(/^\d{8,14}$/, 'Not a product barcode') });

const limitSchema = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) });

const router = Router();
router.use(requireAuth());

router.get('/', async (req, res) => {
  const opts = parse(searchSchema, req.query);
  res.json({ data: await searchFoods(authContext(req).user.id, opts) });
});

router.post('/', async (req, res) => {
  const input = parse(foodSchema, req.body);
  res.status(201).json({ data: await createFood(authContext(req).user.id, input) });
});

router.get('/recent', async (req, res) => {
  const { limit } = parse(limitSchema, req.query);
  res.json({ data: await listRecent(authContext(req).user.id, limit) });
});

router.get('/favorites', async (req, res) => {
  res.json({ data: await listFavorites(authContext(req).user.id) });
});

// "What to eat?": healthy dishes for a meal.
router.get('/ideas', async (req, res) => {
  const opts = parse(ideasSchema, req.query);
  res.json({ data: await listIdeas(opts) });
});

// Foods ranked by health rating, best first unless asked otherwise.
router.get('/ratings', async (req, res) => {
  const opts = parse(ratingsSchema, req.query);
  res.json({ data: await listRatings(authContext(req).user.id, opts) });
});

// The shelves of packaged products, with how many rated products are on each.
router.get('/categories', async (_req, res) => {
  res.json({ data: await listCategories() });
});

// "Let us know": asks the team to add a product the scan did not find. Sends an email; adds nothing.
router.post('/requests', async (req, res) => {
  const { barcode } = parse(z.object({ barcode: barcodeParams.shape.code }), req.body);
  res.status(202).json({ data: await requestProduct(authContext(req).user, barcode) });
});

router.get('/barcode/:code', async (req, res) => {
  const { code } = parse(barcodeParams, req.params);
  res.json({ data: await scanBarcode(authContext(req).user.id, code) });
});

router.get('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await getFood(authContext(req).user.id, id) });
});

// The rating page of one food: the food with its ingredients, and better rated alternatives.
router.get('/:id/rating', async (req, res) => {
  const { id } = parse(idParams, req.params);
  const userId = authContext(req).user.id;
  const [rating, photoPending] = await Promise.all([getFoodRating(userId, id), hasPendingPhoto(userId, id)]);
  res.json({ data: { ...rating, photoPending } });
});

// A photo for a food that has none. Kept for the team to look at; the food is not changed.
router.post('/:id/photo', async (req, res) => {
  const { id } = parse(idParams, req.params);
  const { imageBase64 } = parse(z.object({ imageBase64: z.string().min(100).max(5_500_000) }), req.body);
  res.status(201).json({ data: await contributePhoto(authContext(req).user, id, imageBase64) });
});

router.patch('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  const input = parse(foodUpdateSchema, req.body);
  res.json({ data: await updateFood(authContext(req).user.id, id, input) });
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  await deleteFood(authContext(req).user.id, id);
  res.json({ data: { deleted: true } });
});

router.put('/:id/favorite', async (req, res) => {
  const { id } = parse(idParams, req.params);
  await setFavorite(authContext(req).user.id, id, true);
  res.json({ data: { isFavorite: true } });
});

router.delete('/:id/favorite', async (req, res) => {
  const { id } = parse(idParams, req.params);
  await setFavorite(authContext(req).user.id, id, false);
  res.json({ data: { isFavorite: false } });
});

export default router;
