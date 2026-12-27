import { Router } from 'express';
import { z } from 'zod';
import { describesMeal } from '../ai/prism';
import { runAi } from '../ai/router';
import { mealItems, mealTextRequest, spokenCoachRequest } from '../ai/tasks';
import { AppError } from '../lib/errors';
import { parse } from '../lib/validation';
import { AUDIO_TYPES, type AudioType, speak, SPOKEN_LANGUAGES, spokenLanguageCodes, transcribe } from '../speech/sarvamSpeech';
import { sarvam, tryLimits } from './shared';

// "Try it" on the website: say a meal, see it worked out and hear the coach, with no account.
// Nothing is saved.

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

const router = Router();
router.use(tryLimits);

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
  const items = mealItems(data.items, { text: heard.text }).map(({ name, quantity, unit, caloriesKcal, proteinG }) => ({ name, quantity, unit, caloriesKcal, proteinG }));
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
