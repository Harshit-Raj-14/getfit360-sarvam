import { AiImage } from '../types';

// Sarvam Vision, the model behind Sarvam Document AI. Its Extract call fills in a schema from
// an image; here the schema asks for the food in a photo (or the dishes on a menu). It names
// what it sees; the nutrition is worked out from that by Sarvam 105B (sarvamProvider.ts).

const JOBS = 'https://api.sarvam.ai/doc-ai/v1/job';
const POLL_MS = 700;
const EXTENSIONS: Record<AiImage['mediaType'], string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const text = (description: string) => ({ type: 'string', description });

const PHOTO_SCHEMA = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['meal', 'menu', 'none'],
      description: 'meal: a photo of food or drink. menu: a printed or on-screen list of dishes. none: neither.',
    },
    foods: {
      type: 'array',
      description: 'Every food and drink visible in the photo, or every dish listed on the menu. Look at the picture itself: a meal has no text.',
      items: {
        type: 'object',
        properties: {
          name: text('Name of the dish, e.g. roti, dal tadka, masala dosa, boondi raita'),
          quantity: { type: 'number', description: 'How many pieces, bowls, cups or plates of it are visible. 1 for a dish on a menu.' },
          unit: text('piece, bowl, cup, glass or plate'),
          printedNutrition: text('Nutrition values printed next to it or on its pack, exactly as printed. Empty when none.'),
        },
      },
    },
  },
};

export interface SeenFood {
  name: string;
  quantity: number | null;
  unit: string | null;
  printedNutrition: string | null;
}

export interface SeenPhoto {
  kind: string;
  foods: SeenFood[];
}

export async function readFoodPhoto(image: AiImage, options: { apiKey: string; timeoutMs: number }): Promise<SeenPhoto> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  const headers = { 'api-subscription-key': options.apiKey };
  const call = async (path: string, init?: RequestInit) => {
    const response = await fetch(`${JOBS}/${path}`, { ...init, headers, signal });
    if (!response.ok) throw new Error(`Sarvam Vision answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    return (await response.json()) as Record<string, any>;
  };

  const form = new FormData();
  const base64 = image.base64.replace(/^data:[^,]*,/, '');
  form.append('file', new Blob([new Uint8Array(Buffer.from(base64, 'base64'))], { type: image.mediaType }), `photo.${EXTENSIONS[image.mediaType]}`);
  form.append('language', 'en-IN');
  form.append('schema', JSON.stringify(PHOTO_SCHEMA));
  const { job_id: jobId } = await call('extract', { method: 'POST', body: form });

  for (;;) {
    const { status } = await call(`${jobId}/status`);
    if (status === 'completed') break;
    if (status === 'failed' || status === 'rejected' || status === 'partially_completed') throw new Error(`Sarvam Vision job ${status}`);
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
    signal.throwIfAborted();
  }

  const { result } = await call(`${jobId}/results`);
  const foods: SeenFood[] = (Array.isArray(result?.foods) ? result.foods : []).filter((f: SeenFood | null) => f?.name?.trim());
  return { kind: foods.length ? (result?.kind ?? 'meal') : 'none', foods };
}
