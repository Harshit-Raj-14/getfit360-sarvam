import { env } from '../lib/env';
import { logger } from '../lib/logger';

// Finds foods by meaning when the words do not match: "दही" or "yoghurt" for Curd. It uses the
// embeddings of Sarvam's Token Factory: EmbeddingGemma 2, an open model by Google that Sarvam
// runs. Names that mean alike get vectors that point the same way, in any language.

const URL = 'https://api.sarvam.ai/v2/embeddings';
const TIMEOUT_MS = 6_000;
/** Unrelated words score up to about 0.87 with this model, so only what is above that is offered. */
const CLOSE = 0.88;
const MOST = 3;

/** The vectors of food names, which do not change. Cleared when it has grown large. */
const known = new Map<string, number[]>();
const KEEP = 2_000;

async function embed(texts: string[]): Promise<number[][]> {
  const response = await fetch(URL, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'api-subscription-key': env.SARVAM_API_KEY ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'embeddinggemma-2', input: texts.map(text => `task: sentence similarity | query: ${text}`) }),
  });
  if (!response.ok) throw new Error(`${response.status}: ${(await response.text()).slice(0, 200)}`);
  const { data } = (await response.json()) as { data: { embedding: number[] }[] };
  return data.map(item => item.embedding);
}

/** The foods closest in meaning to what was typed, best first. None when nothing is close, or it cannot be asked. */
export async function closestFoods(query: string, foods: string[]): Promise<string[]> {
  try {
    if (known.size > KEEP) known.clear();
    const names = [...new Set(foods)];
    const missing = names.filter(name => !known.has(name));
    const [asked, ...vectors] = await embed([query, ...missing]);
    missing.forEach((name, i) => known.set(name, vectors[i]!));
    return names
      .map(name => ({ name, score: known.get(name)!.reduce((sum, x, i) => sum + x * asked![i]!, 0) }))
      .filter(food => food.score >= CLOSE)
      .sort((a, b) => b.score - a.score)
      .slice(0, MOST)
      .map(food => food.name);
  } catch (err) {
    logger.warn({ message: err instanceof Error ? err.message : String(err) }, 'Finding foods by meaning failed');
    return [];
  }
}
