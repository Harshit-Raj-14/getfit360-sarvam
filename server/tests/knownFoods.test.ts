import { describe, expect, it } from 'vitest';
import { withKnownNumbers } from '../src/ai/knownFoods';
import { type AiItem, mealItems } from '../src/ai/tasks';

const ai = (name: string, quantity: number, unit: string, grams = 0): AiItem => ({
  name, quantity, unit, grams, caloriesKcal: 999, proteinG: 1, carbsG: 1, fatG: 1, sugarG: 1, fiberG: 1, sodiumMg: 1,
  confidence: 0.9, dietType: 'veg', dietConfidence: 0.9, allergens: ['milk'], concerns: [],
});
const kcal = (name: string, quantity: number, unit: string, grams?: number) => mealItems([ai(name, quantity, unit, grams)], {})[0].caloriesKcal;

describe('numbers of everyday foods', () => {
  it('come from the list, for the amount that was eaten', () => {
    expect(kcal('roti', 2, 'piece')).toBe(220);
    expect(kcal('Idlis', 2, 'pieces')).toBe(116);
    expect(kcal('Steamed Rice', 1, 'bowl')).toBe(195);
    expect(kcal('rice', 300, 'g')).toBe(390);
    expect(kcal('chai', 1, 'cup')).toBe(75);
    expect(kcal('milk', 0.5, 'glass')).toBe(75);
    expect(kcal('chai (without sugar)', 1, 'cup')).toBe(35);
  });

  it('are the same however a bowl is called, and more for a plate', () => {
    expect(['bowl', 'katori', 'cup'].map(unit => kcal('dal', 1, unit))).toEqual([180, 180, 180]);
    expect(kcal('dal', 1, 'plate')).toBe(270);
    expect(kcal('chicken biryani', 1, 'bowl')).toBe(320);
  });

  it('cover the common foods the list leaves out', () => {
    expect(kcal('butter roti', 2, 'piece')).toBe(292);
    expect(kcal('roti with ghee', 1, 'piece')).toBe(155);
    expect(kcal('brown rice', 1, 'bowl')).toBe(170);
    expect(kcal('Chole Bhature', 1, 'plate')).toBe(730);
    expect(kcal('bhature', 2, 'pieces') + kcal('chole', 1, 'bowl')).toBe(730);
  });

  it('go by weight when the words do not say how much', () => {
    expect(kcal('rajma', 1, 'small bowl', 100)).toBe(120);
    expect(kcal('rajma', 1, 'small bowl')).toBe(999);
  });

  it('stay as the AI gave them for any other food, however alike its name', () => {
    for (const name of ['tandoori roti', 'biryani', 'chole kulche', 'omelette', 'रोटी']) expect(kcal(name, 1, 'piece', 100)).toBe(999);
  });

  it('stay as they were when they were given by the user, or printed', () => {
    const roti = [ai('roti', 1, 'piece')];
    expect(mealItems(roti, { text: '1 roti of 150 calories' })[0].caloriesKcal).toBe(999);
    expect(mealItems(roti, { text: 'एक रोटी, 150 कैलोरी' })[0].caloriesKcal).toBe(999);
    expect(mealItems(roti, { printed: true })[0].caloriesKcal).toBe(999);
  });

  it('keep tea unsweetened when the AI leaves "without sugar" out', () => {
    const tea = (text: string, ...more: AiItem[]) => mealItems([ai('chai', 1, 'cup'), ...more], { text })[0];
    for (const text of ['chai without sugar', 'बिना चीनी की चाय', 'চিনি ছাড়া চা', 'சர்க்கரை இல்லாத டீ']) expect(tea(text)).toMatchObject({ name: 'chai without sugar', caloriesKcal: 35 });
    expect(tea('एक कप चाय').caloriesKcal).toBe(75);
    expect(tea('chai and a lassi without sugar', ai('lassi', 1, 'glass')).caloriesKcal).toBe(75);
  });

  it('change nothing else about the item', () => {
    const [item] = mealItems([ai('dal', 1, 'bowl')], {});
    expect(item).toMatchObject({ name: 'dal', quantity: 1, unit: 'bowl', grams: 200, proteinG: 9, allergens: ['milk'], dietType: 'veg' });
    expect(withKnownNumbers(item)).toEqual(item);
  });
});
