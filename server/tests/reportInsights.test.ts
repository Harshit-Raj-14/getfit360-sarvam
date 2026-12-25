import { describe, expect, it } from 'vitest';
import { buildInsights, InsightInput } from '../src/lib/reportInsights';
import { emptyTotals } from '../src/lib/totals';

const targets = { caloriesKcal: 2000, proteinG: 100, carbsG: 250, fatG: 55, sugarG: 50, fiberG: 28, sodiumMg: 2300 };

function day(over: Partial<InsightInput> & { eaten?: Partial<typeof targets> } = {}): InsightInput {
  const { eaten, ...rest } = over;
  const totals = { ...emptyTotals(), caloriesKcal: 1950, proteinG: 96, carbsG: 240, fatG: 60, sugarG: 30, fiberG: 29, sodiumMg: 1800, ...eaten };
  return {
    date: '2026-10-03',
    dayOver: true,
    firstName: 'Harshit',
    goalType: 'lose',
    dietPreference: 'vegetarian',
    mealsLogged: 3,
    totals,
    targets,
    byMealType: [
      { mealType: 'breakfast', totals: { ...emptyTotals(), caloriesKcal: 400 } },
      { mealType: 'lunch', totals: { ...emptyTotals(), caloriesKcal: 650 } },
      { mealType: 'dinner', totals: { ...emptyTotals(), caloriesKcal: totals.caloriesKcal - 1050 } },
    ],
    water: { totalMl: 2500, goalMl: 2500, goalMet: true },
    exercise: { burnedKcal: 0, minutes: 0, steps: 0 },
    activities: [],
    streak: 1,
    ...rest,
  };
}

const texts = (list: { text: string }[]) => list.map(i => i.text);

describe('buildInsights', () => {
  it('calls a day on target a goal day, with nothing to fix', () => {
    const r = buildInsights(day());
    expect(r.status).toBe('met');
    expect(r.goalsHit).toBe(3);
    expect(r.bad).toEqual([]);
    expect(texts(r.good)).toContain('Calories on target: 1,950 of 2,000 kcal');
    expect(r.headline).toContain('Harshit');
    expect(r.motivation).toContain('tomorrow');
  });

  it('works out how far over the day went and names the biggest meal', () => {
    const r = buildInsights(day({ eaten: { caloriesKcal: 2500 } }));
    expect(r.status).toBe('missed');
    expect(texts(r.bad)).toContain('500 kcal over your 2,000 kcal target');
    expect(r.tips[0].text).toBe('Trim about 500 kcal tomorrow. Dinner was the biggest at 1,450 kcal, so start there.');
  });

  it('judges calories after exercise', () => {
    const r = buildInsights(
      day({ eaten: { caloriesKcal: 2500, proteinG: 60 }, exercise: { burnedKcal: 450, minutes: 40, steps: 0 } }),
    );
    expect(texts(r.good)).toContain('Calories on target: 2,050 of 2,000 kcal after exercise');
    expect(texts(r.good)).toContain('Burned 450 kcal in 40 min of activity');
  });

  it('names what the user did as a win, even when every goal was hit', () => {
    const cycling = { key: 'cycling', label: 'Cycling', minutes: 45, caloriesKcal: 320, distanceM: 0 };
    const run = { key: 'running', label: 'Running', minutes: 24, caloriesKcal: 210, distanceM: 3200 };
    const r = buildInsights(
      day({ eaten: { caloriesKcal: 2480 }, exercise: { burnedKcal: 530, minutes: 69, steps: 9000 }, activities: [cycling, run] }),
    );
    expect(r.goalsHit).toBe(3);
    expect(texts(r.good)).toContain('Active day: 45 min of cycling and a 3.2 km run, 530 kcal burned');
    expect(r.good).toHaveLength(4);
    const walk = buildInsights(day({ activities: [{ key: 'walking', label: 'Walking', minutes: 30, caloriesKcal: 0, distanceM: 2400 }] }));
    expect(texts(walk.good)).toContain('Active day: a 2.4 km walk');
    const ride = buildInsights(day({ activities: [{ key: 'cycling', label: 'Cycling', minutes: 40, caloriesKcal: 0, distanceM: 12300 }] }));
    expect(texts(ride.good)).toContain('Active day: a 12.3 km ride');
  });

  it('suggests protein foods that fit the diet', () => {
    const veg = buildInsights(day({ eaten: { proteinG: 60 } }));
    expect(texts(veg.bad)).toContain('Protein 40 g short: 60 of 100 g');
    expect(texts(veg.tips).join(' ')).toContain('paneer');
    expect(texts(veg.tips).join(' ')).not.toContain('chicken');
    expect(texts(buildInsights(day({ eaten: { proteinG: 60 }, dietPreference: 'vegan' })).tips).join(' ')).toContain('tofu');
  });

  it('turns a water gap into glasses', () => {
    const r = buildInsights(day({ water: { totalMl: 1600, goalMl: 2500, goalMet: false } }));
    expect(texts(r.bad)).toContain('Water 0.9 L short: 1.6 of 2.5 L');
    expect(texts(r.tips)).toContain('Drink 4 more glasses of water tomorrow to reach 2.5 L.');
    // Calories and protein decide whether the day's goal was reached; water is its own line.
    expect(r.status).toBe('met');
    expect(r.goalsHit).toBe(2);
  });

  it('says so when only one thing was missed', () => {
    const r = buildInsights(day({ eaten: { proteinG: 60 } }));
    expect(r.headline).toBe('Calories on target, protein 40 g short.');
    expect(r.motivation).toContain('So close');
  });

  it('does not call a day that is still going a miss', () => {
    const r = buildInsights(day({ dayOver: false, eaten: { caloriesKcal: 900, proteinG: 40 }, water: { totalMl: 500, goalMl: 2500, goalMet: false } }));
    expect(r.status).toBe('in_progress');
    expect(r.bad).toEqual([]);
    expect(r.headline).toBe('1,100 kcal left to eat today.');
  });

  it('handles a day with nothing logged', () => {
    const r = buildInsights(day({ mealsLogged: 0, totals: emptyTotals() }));
    expect(r.status).toBe('empty');
    expect(texts(r.bad)).toEqual(['No meals were logged']);
    expect(r.motivation).toContain('fresh start');
  });

  it('keeps each list to three lines and works without a name or a goal', () => {
    const r = buildInsights(
      day({
        firstName: null,
        eaten: { caloriesKcal: 2600, proteinG: 50, sugarG: 80, fiberG: 10, sodiumMg: 3000 },
        water: { totalMl: 500, goalMl: 2500, goalMet: false },
      }),
    );
    expect(r.bad).toHaveLength(3);
    expect(r.tips).toHaveLength(3);
    expect(r.motivation).toBe("You showed up and logged it. You can do this tomorrow, and we'll help you get there.");
    expect(buildInsights(day({ targets: null })).status).toBe('no_goal');
  });
});
