import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saysRightNumbers, spokenCoachRequest } from '../src/ai/tasks';
import { env } from '../src/lib/env';
import { dictate, speak, speakCoach, transcribe } from '../src/speech/sarvamSpeech';

beforeEach(() => void (env.SARVAM_API_KEY = 'test-key'));
afterEach(() => {
  env.SARVAM_API_KEY = undefined;
  vi.unstubAllGlobals();
});

describe('Sarvam speech', () => {
  it('turns a recording into words with Saaras, in whatever language was spoken', async () => {
    const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ transcript: ' 2 रोटी ', language_code: 'hi-IN' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await transcribe(Buffer.from('sound').toString('base64'), 'audio/webm')).toEqual({ text: '2 रोटी', language: 'hi-IN' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.sarvam.ai/speech-to-text');
    const form = init!.body as FormData;
    expect([form.get('model'), form.get('language_code')]).toEqual(['saaras:v4', 'unknown']);
    expect((form.get('file') as File).name).toBe('meal.webm');
  });

  it('reads an answer aloud with Bulbul', async () => {
    const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ audios: ['bXAz'] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await speak('வணக்கம்', 'ta-IN')).toBe('bXAz');
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toMatchObject({ model: 'bulbul:v4-flash', language_code: 'ta-IN' });
  });

  it('answers in the voice the user recorded, and in Bulbul when that fails', async () => {
    const clip = { audioBase64: Buffer.from('my voice').toString('base64'), mediaType: 'audio/webm' as const };
    const cloned = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ audio_b64: 'bWluZQ==' }));
    vi.stubGlobal('fetch', cloned);
    expect(await speakCoach('नमस्ते', 'hi-IN', clip)).toBe('bWluZQ==');
    const [url, init] = cloned.mock.calls[0]!;
    const form = init!.body as FormData;
    expect(url).toBe('https://api.sarvam.ai/voices/clone');
    expect([form.get('language_code'), (form.get('ref_audio') as File).name, form.get('voice_id')]).toEqual(['hi-IN', 'voice.webm', null]);

    vi.stubGlobal('fetch', async (url: unknown) => (String(url).endsWith('/voices/clone') ? new Response('bad clip', { status: 400 }) : Response.json({ audios: ['YnVsYnVs'] })));
    expect(await speakCoach('नमस्ते', 'hi-IN', clip)).toBe('YnVsYnVs');
    expect(await speakCoach('नमस्ते', 'hi-IN')).toBe('YnVsYnVs');
  });

  it('writes a spoken message out clean with Dictate', async () => {
    const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ transcript: 'um can I eat rice', text: 'Can I eat rice? ', language_code: 'en-IN' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await dictate(Buffer.from('sound').toString('base64'), 'audio/mp4')).toEqual({ text: 'Can I eat rice?', language: 'en-IN' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.sarvam.ai/v2/dictate');
    expect(JSON.parse(String((init!.body as FormData).get('vocabulary')))).toContainEqual({ word: 'roti' });
  });

  it('gives a plain message when Sarvam fails, and when there is no key', async () => {
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }));
    await expect(speak('hi', 'en-IN')).rejects.toMatchObject({ status: 502, code: 'SPEECH_FAILED' });
    env.SARVAM_API_KEY = undefined;
    await expect(speak('hi', 'en-IN')).rejects.toMatchObject({ status: 503, code: 'AI_NOT_CONFIGURED' });
  });

  it('refuses a coach answer with a wrong number, in any digits', () => {
    expect(saysRightNumbers('इसमें 376 कैलोरी हैं। 2 रोटी खाइए।', 376)).toBe(true);
    expect(saysRightNumbers('इसमें ३७६ कैलोरी हैं।', 376)).toBe(true);
    expect(saysRightNumbers('௩௭௬ கலோரி', 376)).toBe(true);
    expect(saysRightNumbers('৩৭৬ ক্যালোরি', 376)).toBe(true);
    expect(saysRightNumbers('That was 1,240 calories, with 700 left.', 1240, [700])).toBe(true);
    expect(saysRightNumbers('इसमें 276 कैलोरी हैं।', 376)).toBe(false);
    expect(saysRightNumbers('376 calories, and 900 left.', 376)).toBe(false);
    expect(saysRightNumbers('दो सौ छिहत्तर कैलोरी', 376)).toBe(false);
  });

  it('tells the coach what is left, or how far over the goal the day is', () => {
    const ask = (caloriesKcal: number, proteinG: number) =>
      spokenCoachRequest({ language: 'Hindi', foods: ['2 piece roti'], meal: { caloriesKcal: 240, proteinG: 8 }, leftAfter: { caloriesKcal, proteinG } });
    expect(ask(900, 30).prompt).toContain('900 calories left');
    expect(ask(-120, -5).prompt).toContain('120 calories over');
    expect(ask(900, 30).system).not.toContain('{language}');
    expect(ask(900, 30).prompt).toContain('no egg, meat or fish');
  });
});
