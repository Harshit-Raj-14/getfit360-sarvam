import { isTest } from '../lib/env';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { providersFor } from './registry';
import { AiJsonRequest, AiOutcome, AiProvider, AiTask } from './types';

const ATTEMPTS_PER_PROVIDER = 2;
// Vendors regularly answer "overloaded, try again": a short pause before the second attempt rides that out.
const RETRY_DELAY_MS = isTest ? 0 : 2000;
// Nobody waits two minutes for a screen. After this long no new attempt is started, which
// also keeps a request inside a serverless function's time limit.
const TOTAL_BUDGET_MS = 40_000;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Runs a request on the first provider that returns valid output. Each provider
 * gets two attempts (a failed call or output that does not match the schema is
 * retried once); after that the next provider in the chain is tried.
 */
export async function runAi<T>(
  task: AiTask,
  request: AiJsonRequest<T>,
  chosen?: AiProvider[],
): Promise<AiOutcome<T>> {
  const providers = chosen ?? (await providersFor(task));
  if (providers.length === 0) {
    throw new AppError(503, 'AI_NOT_CONFIGURED', 'No AI provider is configured');
  }

  const giveUpAt = Date.now() + TOTAL_BUDGET_MS;
  for (const provider of providers) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_PROVIDER; attempt++) {
      if (Date.now() > giveUpAt) break;
      const started = Date.now();
      try {
        const result = await provider.generateJson(request);
        const parsed = request.schema.safeParse(result.data);
        if (parsed.success) {
          return {
            data: parsed.data,
            provider: provider.name,
            model: result.model,
            usage: result.usage,
            printed: result.printed,
            latencyMs: Date.now() - started,
          };
        }
        logger.warn({ provider: provider.name, attempt, task: request.schemaName }, 'AI output did not match the schema');
      } catch (err) {
        const message = err instanceof Error ? err.message.slice(0, 300) : String(err);
        logger.warn({ provider: provider.name, attempt, task: request.schemaName, message }, 'AI provider failed');
        if (attempt < ATTEMPTS_PER_PROVIDER) await pause(RETRY_DELAY_MS);
      }
    }
  }

  throw new AppError(502, 'AI_PROVIDER_ERROR', 'The AI service is busy right now. Try again in a moment, or enter the values yourself');
}
