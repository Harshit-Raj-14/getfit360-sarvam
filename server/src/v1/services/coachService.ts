import { eq } from 'drizzle-orm';
import { runAi } from '../../ai/router';
import { spokenCoachRequest } from '../../ai/tasks';
import { db } from '../../db/client';
import { profiles } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { speakCoach, SPOKEN_LANGUAGES, type SpokenLanguage, type VoiceClip } from '../../speech/sarvamSpeech';
import { getDay } from './dashboardService';

export interface CoachInput {
  language: SpokenLanguage;
  logDate?: string;
  /** A recording of the voice to answer in, instead of Bulbul's. */
  voice?: VoiceClip;
  items: { name: string; quantity: number; unit: string; caloriesKcal: number; proteinG: number }[];
}

/** What the coach says about a meal the user has just described, in their language: the words and the sound. */
export async function coachOnMeal(userId: string, input: CoachInput) {
  const [day, [profile]] = await Promise.all([
    getDay(userId, input.logDate),
    db.select({ dietPreference: profiles.dietPreference }).from(profiles).where(eq(profiles.id, userId)).limit(1),
  ]);
  const total = (key: 'caloriesKcal' | 'proteinG') => Math.round(input.items.reduce((sum, item) => sum + item[key], 0));
  const meal = { caloriesKcal: total('caloriesKcal'), proteinG: total('proteinG') };
  const left = day.remaining;
  const { data } = await runAi(
    'text',
    spokenCoachRequest({
      language: SPOKEN_LANGUAGES[input.language],
      foods: input.items.map(i => `${i.quantity} ${/^pieces?$/i.test(i.unit) ? '' : `${i.unit} `}${i.name}`),
      dietPreference: profile?.dietPreference,
      meal,
      // The meal is not saved yet, so it is taken off here.
      leftAfter:
        left && left.caloriesKcal !== null
          ? { caloriesKcal: Math.round(left.caloriesKcal - meal.caloriesKcal), proteinG: left.proteinG === null ? null : Math.round(left.proteinG - meal.proteinG) }
          : null,
    }),
  );
  const text = data.reply.trim();
  if (!text) throw new AppError(502, 'AI_PROVIDER_ERROR', 'The coach has no answer right now');
  return { text, audioBase64: await speakCoach(text, input.language, input.voice), mediaType: 'audio/mpeg' as const };
}
