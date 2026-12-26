import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { describesMeal } from '../ai/prism';
import { createSarvamProvider } from '../ai/providers/sarvamProvider';
import { runAi } from '../ai/router';
import { cleanItems, mealTextRequest, spokenCoachRequest } from '../ai/tasks';
import { env } from '../lib/env';
import { AppError } from '../lib/errors';
import { parse } from '../lib/validation';
import { AUDIO_TYPES, type AudioType, speak, SPOKEN_LANGUAGES, spokenLanguageCodes, transcribe } from '../speech/sarvamSpeech';

// "Try it" on the website: say a meal, see it worked out and hear the coach, with no account.
// Nothing is saved. Every request costs money, so both one visitor and everyone together are limited.

const PER_VISITOR_AN_HOUR = 30;
const EVERYONE_A_DAY = 600;

const tooMany = () => {
  throw new AppError(429, 'RATE_LIMITED', 'That is a lot of meals! Please try again later');
};
const limit = (windowMs: number, most: number, shared: boolean) =>
  rateLimit({ windowMs, limit: most, standardHeaders: 'draft-7', legacyHeaders: false, handler: tooMany, ...(shared && { keyGenerator: () => 'everyone' }) });

const mealSchema = z.union([
  z.object({ audioBase64: z.string().min(100).max(4_000_000), mediaType: z.enum(Object.keys(AUDIO_TYPES) as [AudioType, ...AudioType[]]) }),
  z.object({ text: z.string().trim().min(2).max(300) }),
]);

const coachSchema = z.object({
  language: z.enum(spokenLanguageCodes),
  foods: z.array(z.string().trim().min(1).max(120)).min(1).max(15),
  caloriesKcal: z.number().min(0).max(20_000),
  proteinG: z.number().min(0).max(5_000),
});

function sarvam() {
  if (!env.SARVAM_API_KEY) throw new AppError(503, 'AI_NOT_CONFIGURED', 'Sarvam is not set up on this server');
  return createSarvamProvider({ apiKey: env.SARVAM_API_KEY, model: 'sarvam-105b-conversations', timeoutMs: 20_000 });
}

const router = Router();
router.use(limit(60 * 60_000, PER_VISITOR_AN_HOUR, false), limit(24 * 60 * 60_000, EVERYONE_A_DAY, true));

/** A recording or a line of text in, the foods in it out. */
router.post('/meal', async (req, res) => {
  const input = parse(mealSchema, req.body);
  const provider = sarvam();
  const heard = 'text' in input ? { text: input.text, language: null } : await transcribe(input.audioBase64, input.mediaType);
  if (!heard.text) throw new AppError(422, 'NOTHING_HEARD', "Couldn't hear that. Please try again");
  if (!(await describesMeal(heard.text))) {
    throw new AppError(422, 'NOT_A_MEAL', 'That did not sound like a meal. Try "two rotis and a bowl of dal"', { heard: heard.text });
  }
  const { data } = await runAi('text', mealTextRequest(heard.text, {}), [provider]);
  const items = cleanItems(data.items).map(({ name, quantity, unit, caloriesKcal, proteinG }) => ({ name, quantity, unit, caloriesKcal, proteinG }));
  if (items.length === 0) throw new AppError(422, 'NOT_A_MEAL', 'No food found in that. Please try again', { heard: heard.text });
  res.json({ data: { ...heard, items } });
});

/** The coach's spoken answer to that meal. */
router.post('/coach', async (req, res) => {
  const { language, foods, caloriesKcal, proteinG } = parse(coachSchema, req.body);
  const request = spokenCoachRequest({ language: SPOKEN_LANGUAGES[language], foods, meal: { caloriesKcal: Math.round(caloriesKcal), proteinG: Math.round(proteinG) }, leftAfter: null });
  const { data } = await runAi('text', request, [sarvam()]);
  const text = data.reply.trim();
  if (!text) throw new AppError(502, 'AI_PROVIDER_ERROR', 'The coach has no answer right now');
  res.json({ data: { text, audioBase64: await speak(text, language), mediaType: 'audio/mpeg' } });
});

export default router;
