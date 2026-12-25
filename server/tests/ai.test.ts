import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createFakeAiProvider } from './fixtures/fakeAiProvider';
import { runAi } from '../src/ai/router';
import { cleanItems, mealAnalysisSchema, mealImageRequest, mealTextRequest } from '../src/ai/tasks';
import { AiProvider } from '../src/ai/types';

const request = { system: 's', prompt: 'p', schema: z.object({ ok: z.boolean() }), schemaName: 'test' };
const usage = { inputTokens: 1, outputTokens: 1 };

function provider(name: string, generateJson: AiProvider['generateJson']): AiProvider {
  return { name, supportsImages: true, generateJson };
}

describe('runAi', () => {
  it('uses the first provider when it answers correctly', async () => {
    const second = vi.fn();
    const out = await runAi('text', request, [
      provider('a', async () => ({ data: { ok: true }, model: 'm', usage })),
      provider('b', second),
    ]);
    expect(out.provider).toBe('a');
    expect(out.data).toEqual({ ok: true });
    expect(second).not.toHaveBeenCalled();
  });

  it('falls through to the next provider when one throws', async () => {
    const out = await runAi('text', request, [
      provider('a', async () => {
        throw new Error('down');
      }),
      provider('b', async () => ({ data: { ok: false }, model: 'm', usage })),
    ]);
    expect(out.provider).toBe('b');
  });

  it('retries invalid output once, then moves on', async () => {
    const bad = vi.fn(async () => ({ data: { ok: 'yes' }, model: 'm', usage }));
    const out = await runAi('text', request, [
      provider('a', bad),
      provider('b', async () => ({ data: { ok: true }, model: 'm', usage })),
    ]);
    expect(bad).toHaveBeenCalledTimes(2);
    expect(out.provider).toBe('b');
  });

  it('reports a provider error when every provider fails', async () => {
    await expect(
      runAi('text', request, [
        provider('a', async () => {
          throw new Error('down');
        }),
      ]),
    ).rejects.toMatchObject({ status: 502, code: 'AI_PROVIDER_ERROR' });
  });

  it('says so when no provider is configured', async () => {
    await expect(runAi('text', request, [])).rejects.toMatchObject({ status: 503, code: 'AI_NOT_CONFIGURED' });
  });

  it('fake provider satisfies the meal analysis schema', async () => {
    const out = await runAi('text', mealTextRequest('dal and roti', {}), [createFakeAiProvider()]);
    expect(out.data.items.length).toBeGreaterThan(0);
  });
});

describe('cleanItems', () => {
  const item = mealAnalysisSchema.shape.items.element.parse({
    name: ' Roti ',
    quantity: 2,
    unit: '',
    grams: -5,
    caloriesKcal: 220.44,
    proteinG: -1,
    carbsG: 40,
    fatG: 3,
    sugarG: 0,
    fiberG: 6,
    sodiumMg: 100,
    confidence: 1.7,
    dietType: 'veg',
    dietConfidence: 0.9,
    allergens: ['gluten'],
    concerns: [],
  });

  it('clamps numbers into valid ranges', () => {
    const [clean] = cleanItems([item]);
    expect(clean).toMatchObject({ name: 'Roti', unit: 'serving', grams: null, caloriesKcal: 220.4, proteinG: 0, confidence: 1 });
  });

  it('drops items with no name or no quantity', () => {
    expect(cleanItems([{ ...item, name: '  ' }, { ...item, quantity: 0 }])).toEqual([]);
  });
});

describe('meal prompts', () => {
  it("give the user's diet and cuisines as clues for look-alike foods", () => {
    const image = { base64: 'AAAA', mediaType: 'image/jpeg' as const };
    for (const req of [
      mealTextRequest('tikka', { dietPreference: 'vegetarian', cuisines: ['north indian'], mealType: 'lunch' }),
      mealImageRequest(image, { dietPreference: 'vegetarian', cuisines: ['north indian'], mealType: 'lunch' }),
    ]) {
      expect(req.prompt).toContain('Meal: lunch.');
      expect(req.prompt).toContain('vegetarian (no meat, fish or eggs)');
      expect(req.prompt).toContain('look-alikes');
      expect(req.prompt).toContain('Cuisines the user usually eats: north indian.');
    }
  });

  it('say nothing of diet when the user has no preference', () => {
    const req = mealTextRequest('dal', { dietPreference: 'no_preference', cuisines: [] });
    expect(req.prompt).not.toContain('diet');
    expect(req.prompt).not.toContain('Cuisines');
  });
});

describe('diet type of an item', () => {
  const base = { name: 'Roll', quantity: 1, unit: 'piece', grams: 150, caloriesKcal: 300, proteinG: 12, carbsG: 35, fatG: 12, sugarG: 2, fiberG: 2, sodiumMg: 500, confidence: 0.7 };

  it('keeps a known kind and how sure the AI is of it', () => {
    const [item] = cleanItems([{ ...base, dietType: ' NonVeg ', dietConfidence: 0.9 }]);
    expect(item.dietType).toBe('nonveg');
    expect(item.dietConfidence).toBe(0.9);
  });

  it('drops a kind the app does not know, and keeps the confidence between 0 and 1', () => {
    const [item] = cleanItems([{ ...base, dietType: 'pescatarian', dietConfidence: 3 }]);
    expect(item.dietType).toBeNull();
    expect(item.dietConfidence).toBe(1);
  });

  it('tells the AI to pick the look-alike that fits the diet unless it is sure', () => {
    const req = mealTextRequest('a roll', { dietPreference: 'vegetarian' });
    expect(req.prompt).toContain('paneer or a chicken roll');
    expect(req.prompt).toContain('0.75 or more sure');
  });
});

describe('allergens and health concerns of an item', () => {
  const base = { name: 'Kaju curry', quantity: 1, unit: 'bowl', grams: 200, caloriesKcal: 380, proteinG: 9, carbsG: 18, fatG: 30, sugarG: 6, fiberG: 3, sodiumMg: 700, confidence: 0.8, dietType: 'veg', dietConfidence: 0.9 };

  it('keeps only the allergens and concerns the app knows, each once', () => {
    const [item] = cleanItems([{ ...base, allergens: ['Tree nut', 'milk', 'milk', 'nightshade'], concerns: ['high_sodium', 'spicy'] }]);
    expect(item.allergens).toEqual(['milk', 'tree_nut']);
    expect(item.concerns).toEqual(['high_sodium']);
  });

  it("asks the AI to look harder for the user's allergens and to mind high levels", () => {
    const req = mealTextRequest('kaju curry', { allergies: ['milk', 'tree_nut'], healthConditions: { bloodPressure: 'high', bloodSugar: 'normal' } });
    expect(req.prompt).toContain('The user is allergic to: milk and dairy, tree nuts');
    expect(req.prompt).toContain("The user's health: high blood pressure.");
    expect(req.prompt).not.toContain('blood sugar');
  });
});
