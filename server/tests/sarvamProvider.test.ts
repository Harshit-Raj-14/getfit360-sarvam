import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createSarvamProvider } from '../src/ai/providers/sarvamProvider';

const request = { system: 's', prompt: '2 roti aur dal', schema: z.object({ ok: z.boolean() }), schemaName: 'test' };
const image = { base64: Buffer.from('photo').toString('base64'), mediaType: 'image/jpeg' as const };
const sarvam = () => createSarvamProvider({ apiKey: 'test-key', model: 'sarvam-105b-conversations', timeoutMs: 5000 });

const chatAnswer = {
  model: 'sarvam-105b-conversations',
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '{"ok":true}', refusal: null } }],
  usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
};

/** Answers each Sarvam address, and records what was asked. */
function stubSarvam(status = 'completed') {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/chat/completions')) return Response.json(chatAnswer);
    if (url.endsWith('/extract')) return Response.json({ job_id: 'j1' }, { status: 201 });
    if (url.endsWith('/status')) return Response.json({ status });
    return Response.json({ result: { kind: 'meal', foods: [{ name: 'dosa', quantity: 1, unit: 'piece' }, { name: null }] } });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('Sarvam provider', () => {
  it('sends words to Sarvam 105B, with the schema in the prompt', async () => {
    const calls = stubSarvam();
    const result = await sarvam().generateJson(request);

    expect(result).toMatchObject({ data: { ok: true }, usage: { inputTokens: 3, outputTokens: 2 } });
    expect(calls.map(c => c.url)).toEqual(['https://api.sarvam.ai/v2/chat/completions']);
    const body = JSON.parse(String(calls[0]!.init?.body));
    expect(body.messages[0].content).toContain('"ok":{"type":"boolean"}');
    expect(body).toMatchObject({ model: 'sarvam-105b-conversations', max_tokens: 4000, response_format: { type: 'json_schema' } });
  });

  it('reads a photo with Sarvam Vision, then asks Sarvam 105B about the foods', async () => {
    const calls = stubSarvam();
    const result = await sarvam().generateJson({ ...request, image });

    expect(result.model).toBe('sarvam-vision-v1 + sarvam-105b-conversations');
    expect(calls.every(c => c.url.startsWith('https://api.sarvam.ai/'))).toBe(true);
    const chat = String(calls.at(-1)!.init?.body);
    expect(chat).toContain('dosa');
    expect(chat).not.toContain('image_url');
  });

  it('fails when Sarvam Vision cannot read the photo', async () => {
    stubSarvam('failed');
    await expect(sarvam().generateJson({ ...request, image })).rejects.toThrow('Sarvam Vision job failed');
  });
});
