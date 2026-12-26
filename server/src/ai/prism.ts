import { env } from '../lib/env';
import { logger } from '../lib/logger';

// Sarvam Prism answers a question with a choice and how sure it is, instead of writing text.

const URL = 'https://api.sarvam.ai/v2/systemone';
const TIMEOUT_MS = 6_000;
/** Turned away only when Prism is this sure: a real meal refused is worse than an odd one let through. */
const SURE = 0.8;

const QUESTION = {
  type: 'choice',
  instructions: 'What is the user of a food diary telling it? They may speak any Indian language or English, or mix them.',
  criteria: {
    meal: 'Names at least one food or drink they had or are having',
    other: 'Names no food or drink they had: a greeting, a question, a different topic or unclear words',
  },
};

/** Whether the words describe a meal. When Prism cannot be asked, they are taken to. */
export async function describesMeal(text: string): Promise<boolean> {
  try {
    const response = await fetch(URL, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'api-subscription-key': env.SARVAM_API_KEY ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'sarvam-prism', state: text, questions: { kind: QUESTION } }),
    });
    if (!response.ok) throw new Error(`${response.status}: ${(await response.text()).slice(0, 200)}`);
    const answer = (await response.json()) as { answers: { kind: { probabilities: Record<string, number> } } };
    return !((answer.answers.kind.probabilities.other ?? 0) >= SURE);
  } catch (err) {
    logger.warn({ message: err instanceof Error ? err.message : String(err) }, 'Sarvam Prism failed');
    return true;
  }
}
