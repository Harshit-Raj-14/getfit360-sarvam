import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/lib/env';
import app from '../src/try/tryApp';

const realFetch = globalThis.fetch;
let server: Server;
let calls: string[];

const item = {
  name: 'Roti', quantity: 2, unit: 'piece', grams: 80, caloriesKcal: 240, proteinG: 8, carbsG: 46, fatG: 3, sugarG: 1, fiberG: 6,
  sodiumMg: 10, confidence: 0.9, dietType: 'vegan', dietConfidence: 0.9, allergens: ['gluten'], concerns: [],
};

/** Stands in for Sarvam; `other` is how sure Prism is that no meal was described. */
function sarvam(other: number | null) {
  vi.stubGlobal('fetch', async (url: unknown) => {
    const path = new URL(String(url)).pathname;
    calls.push(path);
    if (path === '/speech-to-text') return Response.json({ transcript: 'दो रोटी', language_code: 'hi-IN' });
    if (path === '/v2/systemone') return other === null ? new Response('busy', { status: 503 }) : Response.json({ answers: { kind: { probabilities: { meal: 1 - other, other } } } });
    if (path === '/text-to-speech') return Response.json({ audios: ['bXAz'] });
    const content = JSON.stringify({ items: [item], notes: '', reply: '240 कैलोरी, बहुत बढ़िया' });
    return Response.json({ model: 'sarvam-105b', choices: [{ message: { content } }] });
  });
}

const post = async (path: string, body: unknown, base = '/api/try') => {
  const { port } = server.address() as AddressInfo;
  const res = await realFetch(`http://127.0.0.1:${port}${base}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

beforeAll(() => new Promise<void>(done => void (server = app.listen(0, '127.0.0.1', () => done()))));
afterAll(() => void server.close());
beforeEach(() => {
  calls = [];
  env.SARVAM_API_KEY = 'test-key';
});
afterEach(() => {
  env.SARVAM_API_KEY = undefined;
  vi.unstubAllGlobals();
});

describe('Try it', () => {
  it('turns a recording into foods: Saaras, then Prism, then Sarvam 105B', async () => {
    sarvam(0.02);
    const { status, body } = await post('meal', { audioBase64: 'A'.repeat(200), mediaType: 'audio/webm' });
    expect(status).toBe(200);
    expect(body.data).toEqual({ text: 'दो रोटी', language: 'hi-IN', items: [{ name: 'Roti', quantity: 2, unit: 'piece', caloriesKcal: 240, proteinG: 8 }] });
    expect(calls).toEqual(['/speech-to-text', '/v2/systemone', '/v2/chat/completions']);
  });

  it('stops before Sarvam 105B when Prism is sure it is not a meal', async () => {
    sarvam(0.97);
    const { status, body } = await post('meal', { text: 'what is the weather' });
    expect([status, body.error.code, body.error.details.heard]).toEqual([422, 'NOT_A_MEAL', 'what is the weather']);
    expect(calls).toEqual(['/v2/systemone']);
  });

  it('carries on when Prism is unsure or cannot be reached', async () => {
    for (const other of [0.6, null]) {
      sarvam(other);
      expect((await post('meal', { text: '2 roti' })).status).toBe(200);
    }
  });

  it('answers aloud in the language that was spoken', async () => {
    sarvam(0);
    const { body } = await post('coach', { language: 'hi-IN', foods: ['2 Roti'], caloriesKcal: 240, proteinG: 8 });
    expect(body.data).toEqual({ text: '240 कैलोरी, बहुत बढ़िया', audioBase64: 'bXAz', mediaType: 'audio/mpeg' });
  });

  it('refuses a language Bulbul does not speak, and an empty request', async () => {
    sarvam(0);
    expect((await post('coach', { language: 'fr-FR', foods: ['x'], caloriesKcal: 1, proteinG: 1 })).status).toBe(400);
    expect((await post('meal', {})).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('answers the guest app as the full server would: hear, work out, speak', async () => {
    sarvam(0);
    const ai = '/api/v1/ai';
    expect((await post('speech/transcribe', { audioBase64: 'A'.repeat(200), mediaType: 'audio/webm' }, ai)).body.data).toEqual({ text: 'दो रोटी', language: 'hi-IN' });
    const meal = (await post('analyze', { type: 'text', text: 'दो रोटी', inputMethod: 'voice' }, ai)).body.data;
    expect(meal).toMatchObject({ kind: 'meal', items: [{ name: 'Roti', caloriesKcal: 240 }] });
    expect((await post('speech/coach', { language: 'hi-IN', items: meal.items }, ai)).body.data.audioBase64).toBe('bXAz');
  });

  it('never points at a real database', () => {
    expect(process.env.DATABASE_URL).toContain('localhost:1/');
  });
});
