import { Router } from 'express';
import { z } from 'zod';
import { closestFoods } from '../../ai/foodMatch';
import { enabledProviders } from '../../ai/registry';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { voiceLimiter } from '../../auth/middleware/rateLimit';
import { parse } from '../../lib/validation';
import { AUDIO_TYPES, type AudioType, dictate, spokenLanguageCodes, transcribe } from '../../speech/sarvamSpeech';
import { id, idParams, mealType } from '../schemas';
import { analyzeMeal, estimateFood, getAnalysis, recommendMeals } from '../services/aiAnalysisService';
import { coachOnMeal } from '../services/coachService';

/** About 3 MB of image; the app sends a photo shrunk to well under that. */
const MAX_PHOTO_BASE64_CHARS = 4_000_000;

const analyzeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string().trim().min(2).max(2000),
    inputMethod: z.enum(['typed', 'voice']).default('typed'),
    mealType: mealType.optional(),
    requestId: id.optional(),
  }),
  z.object({
    type: z.literal('image'),
    // The photo itself (Base64, with or without a "data:" prefix). It is read and not kept.
    imageBase64: z.string().min(100).max(MAX_PHOTO_BASE64_CHARS),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
    hint: z.string().trim().max(500).optional(),
    inputMethod: z.literal('camera').default('camera'),
    mealType: mealType.optional(),
    // Made by the app for this one analysis. The app asks again with the same id when the
    // connection dropped while it waited, and gets the answer that was already worked out.
    requestId: id.optional(),
    // Found in the gallery by auto-scan, not chosen by the user: see AI_AUTOSCAN_DAILY_QUOTA.
    autoScan: z.boolean().default(false),
  }),
]);

/** What was typed in the food search, and the names it may mean. */
const matchSchema = z.object({ query: z.string().trim().min(2).max(60), foods: z.array(z.string().trim().min(1).max(200)).min(1).max(100) });

const recommendSchema = z.object({
  mealType: mealType.optional(),
  count: z.number().int().min(1).max(5).default(3),
});

const MAX_AUDIO_BASE64_CHARS = 4_000_000;

const transcribeSchema = z.object({
  audioBase64: z.string().min(100).max(MAX_AUDIO_BASE64_CHARS),
  mediaType: z.enum(Object.keys(AUDIO_TYPES) as [AudioType, ...AudioType[]]),
});

const coachSchema = z.object({
  language: z.enum(spokenLanguageCodes),
  /** The voice to answer in, recorded by the user. */
  voice: z.object({ audioBase64: z.string().min(100).max(1_500_000), mediaType: z.enum(Object.keys(AUDIO_TYPES) as [AudioType, ...AudioType[]]) }).optional(),
  logDate: z.iso.date().optional(),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        quantity: z.number().positive().max(10_000),
        unit: z.string().trim().max(50),
        caloriesKcal: z.number().min(0).max(20_000),
        proteinG: z.number().min(0).max(5_000),
      }),
    )
    .min(1)
    .max(30),
});

const router = Router();
router.use(requireAuth());

// Lets the app hide AI input when no provider is configured.
router.get('/status', async (_req, res) => {
  res.json({ data: { available: (await enabledProviders()).size > 0 } });
});

// Returns draft items; nothing is logged until the app posts them to /meals.
router.post('/analyze', async (req, res) => {
  const input = parse(analyzeSchema, req.body);
  res.json({ data: await analyzeMeal(authContext(req).user.id, input) });
});

router.get('/analyses/:id', async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await getAnalysis(authContext(req).user.id, id) });
});

// A food that is not in the list yet: returns it, adding it to the shared list on first use.
router.post('/foods/estimate', async (req, res) => {
  const { name } = parse(z.object({ name: z.string().trim().min(2).max(100) }), req.body);
  res.json({ data: await estimateFood(authContext(req).user.id, name) });
});

router.post('/recommendations/meals', async (req, res) => {
  const opts = parse(recommendSchema, req.body);
  res.json({ data: await recommendMeals(authContext(req).user.id, opts) });
});

// What the user said, as text. The recording is read once and not kept.
// Foods by meaning, for a search that found nothing by its letters.
router.post('/foods/match', async (req, res) => {
  const { query, foods } = parse(matchSchema, req.body);
  res.json({ data: { names: await closestFoods(query, foods) } });
});

router.post('/speech/transcribe', voiceLimiter, async (req, res) => {
  const { audioBase64, mediaType } = parse(transcribeSchema, req.body);
  res.json({ data: await transcribe(audioBase64, mediaType) });
});

// A spoken message, written out clean for the user to check before sending.
router.post('/speech/dictate', voiceLimiter, async (req, res) => {
  const { audioBase64, mediaType } = parse(transcribeSchema, req.body);
  res.json({ data: await dictate(audioBase64, mediaType) });
});

// The coach's spoken answer to a meal, in the language the user spoke.
router.post('/speech/coach', voiceLimiter, async (req, res) => {
  const input = parse(coachSchema, req.body);
  res.json({ data: await coachOnMeal(authContext(req).user.id, input) });
});

export default router;
