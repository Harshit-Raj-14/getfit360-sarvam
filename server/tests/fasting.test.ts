import { describe, expect, it } from 'vitest';
import { buildInsights, InsightInput } from '../src/lib/reportInsights';
import { emptyTotals } from '../src/lib/totals';
import { fastHours, skipsFood } from '../src/v1/services/fastService';

const targets = { caloriesKcal: 2000, proteinG: 100, carbsG: 250, fatG: 55, sugarG: 50, fiberG: 28, sodiumMg: 2300 };

/** A day with nothing eaten and a little water: a fast, when `fast` says so. */
function fastDay(over: Partial<InsightInput> = {}): InsightInput {
  return {
    date: '2026-10-03',
    dayOver: true,
    firstName: 'Harshit',
    goalType: 'lose',
    dietPreference: 'vegetarian',
    mealsLogged: 0,
    totals: emptyTotals(),
    targets,
    byMealType: [],
    water: { totalMl: 500, goalMl: 2500, goalMet: false },
    exercise: { burnedKcal: 0, minutes: 0, steps: 0 },
    activities: [],
    streak: 4,
    ...over,
  };
}

const texts = (list: { text: string }[]) => list.map(i => i.text);

describe('fastHours', () => {
  it('measures a finished timed fast to a tenth of an hour', () => {
    expect(fastHours({ startedAt: '2026-10-03T20:00:00Z', endedAt: '2026-10-04T12:15:00Z' })).toBe(16.3);
  });

  it('measures a fast still going up to now', () => {
    const now = new Date('2026-10-04T08:00:00Z');
    expect(fastHours({ startedAt: '2026-10-03T20:00:00Z', endedAt: null }, now)).toBe(12);
  });

  it('has no hours for a day marked as a fast', () => {
    expect(fastHours({ startedAt: null, endedAt: null })).toBeNull();
  });
});

describe('skipsFood', () => {
  it('is true only for the fasts with no food', () => {
    expect(['full', 'nirjala', 'vrat', 'intermittent', null].map(k => skipsFood(k as never))).toEqual([true, true, false, false, false]);
  });
});

describe('the report on a fast day', () => {
  it('calls a full-day fast a fasting day, not an empty one, and blames nothing on food', () => {
    const r = buildInsights(fastDay({ fast: { kind: 'full', hours: null } }));
    expect(r.status).toBe('fasting');
    expect(r.headline).toBe('A fasting day: no food.');
    expect(texts(r.good)).toContain('You kept a full-day fast');
    expect(texts(r.bad)).not.toContain('No meals were logged');
    expect(r.bad.some(i => i.kind === 'calories' || i.kind === 'protein')).toBe(false);
    // Water still counts on a full-day fast.
    expect(r.bad.some(i => i.kind === 'water')).toBe(true);
  });

  it('does not count water against a nirjala fast', () => {
    const r = buildInsights(fastDay({ fast: { kind: 'nirjala', hours: null } }));
    expect(r.headline).toBe('A nirjala fast: no food and no water.');
    expect([...r.bad, ...r.tips].some(i => i.kind === 'water')).toBe(false);
    expect(r.goalsTotal).toBe(0);
  });

  it('judges a full-day fast given up with a meal like any other day', () => {
    const eaten = { ...emptyTotals(), caloriesKcal: 2600, proteinG: 60 };
    const r = buildInsights(fastDay({ fast: { kind: 'full', hours: null }, mealsLogged: 2, totals: eaten }));
    expect(r.status).toBe('missed');
    expect(r.bad.some(i => i.kind === 'calories')).toBe(true);
  });

  it('counts water again on a nirjala fast given up with a meal', () => {
    const eaten = { ...emptyTotals(), caloriesKcal: 1900, proteinG: 95 };
    const r = buildInsights(fastDay({ fast: { kind: 'nirjala', hours: null }, mealsLogged: 1, totals: eaten }));
    expect(r.bad.some(i => i.kind === 'water')).toBe(true);
  });

  it('judges a vrat on what was eaten, and notes the fast', () => {
    const eaten = { ...emptyTotals(), caloriesKcal: 1300, proteinG: 40 };
    const r = buildInsights(fastDay({ fast: { kind: 'vrat', hours: null }, mealsLogged: 2, totals: eaten }));
    expect(r.status).toBe('missed');
    expect(texts(r.good)).toContain('You kept a vrat');
  });

  it('gives the length of a timed fast', () => {
    const r = buildInsights(fastDay({ fast: { kind: 'intermittent', hours: 16.5 }, mealsLogged: 2 }));
    expect(texts(r.good)).toContain('You kept a timed fast for 16.5 h');
  });
});
