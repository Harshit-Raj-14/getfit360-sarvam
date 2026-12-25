import { env } from '../lib/env';
import { properties } from '../lib/properties';
import { createSarvamProvider } from './providers/sarvamProvider';
import { AiProvider, AiTask } from './types';

// The app runs on Sarvam AI alone. It is switched on by giving SARVAM_API_KEY in .env; the
// model and the timeout are system properties (lib/properties.ts), changed from the control
// panel without a deploy.

// The provider is made again only when its settings change, not on every request.
let built: { settings: string; provider: AiProvider } | null = null;

/** The providers that have a key, by name. */
export async function enabledProviders(): Promise<Map<string, AiProvider>> {
  if (!env.SARVAM_API_KEY) return new Map();
  const p = await properties();
  const settings = { model: p.SARVAM_MODEL, timeoutMs: p.AI_TIMEOUT_MS };
  const key = JSON.stringify(settings);
  if (built?.settings !== key) built = { settings: key, provider: createSarvamProvider({ apiKey: env.SARVAM_API_KEY, ...settings }) };
  return new Map([[built.provider.name, built.provider]]);
}

/** Providers to try for a task, in order. */
export async function providersFor(task: AiTask): Promise<AiProvider[]> {
  return [...(await enabledProviders()).values()].filter(p => task !== 'image' || p.supportsImages);
}
