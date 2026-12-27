import { z } from 'zod';
import { AiJsonRequest, AiJsonResult, AiProvider } from '../types';
import { readFoodPhoto } from './sarvamVision';

const CHAT_URL = 'https://api.sarvam.ai/v2/chat/completions';
const MAX_TOKENS = 4000;

export interface SarvamOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
}

/**
 * Sarvam AI, for words and photos. Sarvam 105B reads text only, so a photo takes two steps:
 * Sarvam Vision says which foods are in it, then Sarvam 105B works out the nutrition.
 */
export function createSarvamProvider(options: SarvamOptions): AiProvider {
  async function chat<T>(request: AiJsonRequest<T>): Promise<AiJsonResult> {
    const schema = z.toJSONSchema(request.schema);
    const response = await fetch(CHAT_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(options.timeoutMs),
      headers: { 'api-subscription-key': options.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.model,
        max_tokens: MAX_TOKENS,
        messages: [
          {
            role: 'system',
            // Sarvam holds the answer to the schema but does not show it to the model: without
            // the schema written here, about a third of meals came back empty or broken.
            content: `${request.system}\n\nAnswer with one JSON object only, no other text. It must follow this JSON Schema, with every required field:\n${JSON.stringify(schema)}`,
          },
          { role: 'user', content: request.prompt },
        ],
        response_format: { type: 'json_schema', json_schema: { name: request.schemaName, strict: true, schema } },
      }),
    });
    if (!response.ok) throw new Error(`Sarvam answered ${response.status}: ${(await response.text()).slice(0, 200)}`);

    const answer = (await response.json()) as {
      model: string;
      choices: { message?: { content?: string | null; refusal?: string | null } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const message = answer.choices[0]?.message;
    if (message?.refusal) throw new Error('Sarvam declined the request');
    if (!message?.content) throw new Error('Sarvam returned no content');
    return {
      data: JSON.parse(message.content),
      model: answer.model,
      usage: { inputTokens: answer.usage?.prompt_tokens ?? 0, outputTokens: answer.usage?.completion_tokens ?? 0 },
    };
  }

  return {
    name: 'sarvam',
    supportsImages: true,

    async generateJson<T>(request: AiJsonRequest<T>): Promise<AiJsonResult> {
      if (!request.image) return chat(request);

      const seen = await readFoodPhoto(request.image, options);
      const result = await chat({
        ...request,
        prompt: `${request.prompt}

You cannot see the photo yourself. A vision model looked at it and reported this:
${JSON.stringify(seen)}
Use its kind. Return exactly one item for each food it lists, no others. Keep its quantities unless they make no sense. Use printedNutrition where it is given and estimate the rest.`,
      });
      return { ...result, model: `sarvam-vision-v1 + ${result.model}`, printed: seen.foods.some(f => /\d/.test(f.printedNutrition ?? '')) };
    },
  };
}
