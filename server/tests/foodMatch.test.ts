import { afterEach, describe, expect, it, vi } from 'vitest';
import { closestFoods } from '../src/ai/foodMatch';

afterEach(() => vi.unstubAllGlobals());

describe('foods by meaning', () => {
  it('offers only close foods, best first, and asks for a name once', async () => {
    const vectors: Record<string, number[]> = { दही: [1, 0], Curd: [0.95, 0.3], 'Curd rice': [0.9, 0.4], Banana: [0.2, 0.9] };
    const asked: string[][] = [];
    vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
      const words = (JSON.parse(String(init.body)).input as string[]).map(text => text.split('query: ')[1]!);
      asked.push(words);
      return Response.json({ data: words.map(word => ({ embedding: vectors[word] })) });
    });
    expect(await closestFoods('दही', ['Banana', 'Curd rice', 'Curd'])).toEqual(['Curd', 'Curd rice']);
    await closestFoods('दही', ['Banana', 'Curd rice', 'Curd']);
    expect(asked[1]).toEqual(['दही']);
  });

  it('offers nothing when it cannot be asked', async () => {
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 429 }));
    expect(await closestFoods('दही', ['Curd'])).toEqual([]);
  });
});
