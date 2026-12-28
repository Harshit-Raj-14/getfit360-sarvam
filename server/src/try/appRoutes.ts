import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { closestFoods } from '../ai/foodMatch';
import { runAi } from '../ai/router';
import { cleanItems, mealImageRequest, mealItems, mealRecommendationsRequest, mealTextRequest, photoKind, spokenCoachRequest } from '../ai/tasks';
import { AppError } from '../lib/errors';
import { parse } from '../lib/validation';
import { AUDIO_TYPES, type AudioType, dictate, speakCoach, SPOKEN_LANGUAGES, spokenLanguageCodes, transcribe } from '../speech/sarvamSpeech';
import { sarvam, tryLimits } from './shared';

// The AI routes of the app, for its guest version: the app keeps its data in the browser
// (EXPO_PUBLIC_MOCK) and only asks this server for what needs Sarvam. Same paths and answers
// as src/v1/routes/aiRoutes.ts, but nobody signs in and nothing is stored.

const mealType = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);

const analyzeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().trim().min(2).max(500), mealType: mealType.optional() }),
  z.object({
    type: z.literal('image'),
    imageBase64: z.string().min(100).max(4_000_000),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
    hint: z.string().trim().max(300).optional(),
    mealType: mealType.optional(),
  }),
]);

const transcribeSchema = z.object({
  audioBase64: z.string().min(100).max(4_000_000),
  mediaType: z.enum(Object.keys(AUDIO_TYPES) as [AudioType, ...AudioType[]]),
});

const coachSchema = z.object({
  language: z.enum(spokenLanguageCodes),
  /** The voice to answer in, recorded by the user. */
  voice: z.object({ audioBase64: z.string().min(100).max(1_500_000), mediaType: z.enum(Object.keys(AUDIO_TYPES) as [AudioType, ...AudioType[]]) }).optional(),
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

/** What was typed in the food search, and the names it may mean. */
const matchSchema = z.object({ query: z.string().trim().min(2).max(60), foods: z.array(z.string().trim().min(1).max(200)).min(1).max(100) });

const recommendSchema = z.object({ mealType: mealType.optional(), count: z.number().int().min(1).max(3).default(3) });

const router = Router();

router.get('/status', (_req, res) => {
  res.json({ data: { available: true } });
});

router.use(tryLimits);

router.post('/analyze', async (req, res) => {
  const input = parse(analyzeSchema, req.body);
  const context = { mealType: input.mealType };
  const answer = { analysisId: randomUUID(), provider: 'sarvam' };
  if (input.type === 'text') {
    const { data } = await runAi('text', mealTextRequest(input.text, context), [sarvam()]);
    res.json({ data: { ...answer, kind: 'meal', items: mealItems(data.items, { text: input.text }), notes: data.notes } });
    return;
  }
  const base64 = input.imageBase64.replace(/^data:[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(base64)) throw new AppError(400, 'VALIDATION_ERROR', 'The photo could not be read');
  const { data, printed } = await runAi('image', mealImageRequest({ base64, mediaType: input.mediaType }, { ...context, hint: input.hint }), [sarvam()]);
  const kind = photoKind(data.kind);
  const items = kind === 'menu' ? cleanItems(data.items) : mealItems(data.items, { text: input.hint, printed });
  res.json({ data: { ...answer, kind, items, notes: data.notes } });
});

router.post('/recommendations/meals', async (req, res) => {
  const opts = parse(recommendSchema, req.body);
  const request = mealRecommendationsRequest({ ...opts, cuisines: [], remaining: null, eatenToday: [], usualFoods: [] });
  const { data } = await runAi('text', request, [sarvam()]);
  const suggestions = data.suggestions
    .map(s => ({ title: s.title.trim(), mealType: mealType.safeParse(s.mealType).data ?? opts.mealType ?? 'snack', reason: s.reason.trim(), items: cleanItems(s.items) }))
    .filter(s => s.items.length > 0);
  res.json({ data: { analysisId: randomUUID(), provider: 'sarvam', remaining: null, suggestions } });
});

// Foods by meaning, for a search that found nothing by its letters.
router.post('/foods/match', async (req, res) => {
  const { query, foods } = parse(matchSchema, req.body);
  res.json({ data: { names: await closestFoods(query, foods) } });
});

router.post('/speech/transcribe', async (req, res) => {
  const { audioBase64, mediaType } = parse(transcribeSchema, req.body);
  res.json({ data: await transcribe(audioBase64, mediaType) });
});

// A spoken message, written out clean for the user to check before sending.
router.post('/speech/dictate', async (req, res) => {
  const { audioBase64, mediaType } = parse(transcribeSchema, req.body);
  res.json({ data: await dictate(audioBase64, mediaType) });
});

router.post('/speech/coach', async (req, res) => {
  const { language, items, voice } = parse(coachSchema, req.body);
  const total = (key: 'caloriesKcal' | 'proteinG') => Math.round(items.reduce((sum, item) => sum + item[key], 0));
  const request = spokenCoachRequest({
    language: SPOKEN_LANGUAGES[language],
    foods: items.map(i => `${i.quantity} ${/^pieces?$/i.test(i.unit) ? '' : `${i.unit} `}${i.name}`),
    meal: { caloriesKcal: total('caloriesKcal'), proteinG: total('proteinG') },
    leftAfter: null,
  });
  const { data } = await runAi('text', request, [sarvam()]);
  const text = data.reply.trim();
  if (!text) throw new AppError(502, 'AI_PROVIDER_ERROR', 'The coach has no answer right now');
  res.json({ data: { text, audioBase64: await speakCoach(text, language, voice), mediaType: 'audio/mpeg' } });
});

export default router;
