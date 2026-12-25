import type { AiJsonRequest, AiJsonResult, AiProvider } from '../../src/ai/types';

// Fixed answers, so tests need no API key and never call a real AI provider.

const ITEM = {
  name: 'Dal tadka',
  quantity: 1,
  unit: 'bowl',
  grams: 200,
  caloriesKcal: 180,
  proteinG: 9,
  carbsG: 24,
  fatG: 5,
  sugarG: 2,
  fiberG: 6,
  sodiumMg: 450,
  confidence: 0.75,
  dietType: 'veg',
  dietConfidence: 0.95,
  allergens: ['milk'],
  concerns: [],
};

const ANSWERS: Record<string, unknown> = {
  meal_analysis: {
    items: [ITEM, { ...ITEM, name: 'Roti', quantity: 2, unit: 'piece', grams: 80, caloriesKcal: 220, proteinG: 7, carbsG: 40, fatG: 3 }],
    notes: 'Mock analysis: no AI provider was called.',
  },
  photo_analysis: {
    kind: 'meal',
    items: [ITEM, { ...ITEM, name: 'Steamed rice', grams: 150, caloriesKcal: 195, proteinG: 4, carbsG: 43, fatG: 0.4 }],
    notes: 'Mock analysis: no AI provider was called.',
  },
  food_estimate: {
    isFood: true,
    name: 'Mock chole kulche',
    servingQty: 1,
    servingUnit: 'plate',
    servingGrams: 300,
    caloriesKcal: 520,
    proteinG: 16,
    carbsG: 70,
    fatG: 18,
    saturatedFatG: 5,
    sugarG: 6,
    fiberG: 10,
    sodiumMg: 900,
    isBeverage: false,
    fruitVegPct: 35,
  },
  meal_recommendations: {
    suggestions: [
      { title: 'Dal, roti and salad', mealType: 'dinner', reason: 'Mock suggestion: no AI provider was called.', items: [ITEM] },
    ],
  },
};

export function createFakeAiProvider(): AiProvider {
  return {
    name: 'fake',
    supportsImages: true,
    async generateJson<T>(request: AiJsonRequest<T>): Promise<AiJsonResult> {
      const data = ANSWERS[request.schemaName];
      if (!data) throw new Error(`Fake AI provider has no answer for ${request.schemaName}`);
      return { data, model: 'fake', usage: { inputTokens: 0, outputTokens: 0 } };
    },
  };
}
