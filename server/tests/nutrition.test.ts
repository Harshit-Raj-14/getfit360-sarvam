import { describe, expect, it } from 'vitest';
import { addDays, ageOn, todayIn } from '../src/lib/dates';
import { bulkWeeklyGainKg, calculateTargets, fatAndCarbs, fiberTargetG, sugarTargetG } from '../src/lib/nutrition';

const base = {
  sex: 'male' as const,
  ageYears: 30,
  heightCm: 175,
  weightKg: 80,
  activityLevel: 'moderate' as const,
  goalType: 'maintain' as const,
  weeklyPaceKg: 0,
};

describe('calculateTargets', () => {
  it('matches Mifflin-St Jeor for a known case', () => {
    const t = calculateTargets(base);
    // 10*80 + 6.25*175 - 5*30 + 5 = 1748.75; x1.55 = 2710.56
    expect(t.bmr).toBe(1749);
    expect(t.caloriesKcal).toBe(2711);
    expect(t.proteinG).toBe(128);
  });

  it('subtracts 550 kcal/day for losing 0.5 kg a week and adds it for gaining', () => {
    const maintain = calculateTargets(base).caloriesKcal;
    expect(calculateTargets({ ...base, goalType: 'lose', weeklyPaceKg: 0.5 }).caloriesKcal).toBe(maintain - 550);
    expect(calculateTargets({ ...base, goalType: 'gain', weeklyPaceKg: 0.5 }).caloriesKcal).toBe(maintain + 550);
  });

  it('bulks at 15% over maintenance with 2 g of protein and 1 g of fat per kg', () => {
    const maintain = calculateTargets(base);
    const bulk = calculateTargets({ ...base, goalType: 'bulk', weeklyPaceKg: 0.75 });
    // 2710.56 x 1.15 = 3117.1; the pace is not used.
    expect(bulk.caloriesKcal).toBe(3117);
    expect(bulk.proteinG).toBe(160);
    expect(bulk.fatG).toBe(80);
    // What is left after protein and fat: (3117 - 640 - 720) / 4.
    expect(bulk.carbsG).toBe(439.3);
    expect(bulk.proteinG).toBeGreaterThan(maintain.proteinG);
    // 406.6 kcal a day over is about 0.37 kg a week, inside 0.25 to 0.5% of 80 kg.
    expect(bulkWeeklyGainKg(2710.56)).toBe(0.37);
  });

  it('never goes below the safe minimum', () => {
    const t = calculateTargets({
      ...base,
      sex: 'female',
      weightKg: 45,
      heightCm: 150,
      activityLevel: 'sedentary',
      goalType: 'lose',
      weeklyPaceKg: 1.5,
    });
    expect(t.caloriesKcal).toBe(1200);
  });

  it('macros add up to the calorie target', () => {
    const t = calculateTargets(base);
    expect(Math.abs(t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9 - t.caloriesKcal)).toBeLessThan(5);
  });

  it('keeps protein to 35% of calories and carbohydrate at 130 g on a small target', () => {
    // A heavy person losing fast hits the 1200 kcal floor; 1.6 g/kg would be 192 g of protein.
    const t = calculateTargets({ ...base, sex: 'female', weightKg: 120, activityLevel: 'sedentary', goalType: 'lose', weeklyPaceKg: 1.5 });
    expect(t.caloriesKcal).toBe(1200);
    expect(t.proteinG).toBe(105); // 35% of 1200 kcal
    expect(t.fatG).toBe(28.9); // lowered from 25% so carbohydrate keeps 130 g
    expect(t.carbsG).toBe(130);
  });

  it('sets sugar at 5% of calories up to 30 g, and fibre at 14 g per 1000 kcal but at least 25 g', () => {
    const t = calculateTargets(base); // 2711 kcal
    expect(t.sugarG).toBe(30);
    expect(t.fiberG).toBe(38);
    expect(sugarTargetG(2000)).toBe(25);
    expect(fiberTargetG(1200)).toBe(25);
  });
});

describe('fatAndCarbs', () => {
  it('takes a quarter from fat when there is room', () => {
    expect(fatAndCarbs(2000, 100)).toEqual({ fatG: 55.6, carbsG: 274.9 });
  });

  it('keeps the protein a dietitian set, lowering fat no further than 20%', () => {
    const { fatG, carbsG } = fatAndCarbs(1000, 160);
    expect(fatG).toBe(22.2);
    expect(carbsG).toBe(40.1); // still under 130 g: the sheet warns about it
  });
});

describe('dates', () => {
  it('gives the local day for a timezone', () => {
    const lateUtc = new Date('2026-10-01T20:00:00Z');
    expect(todayIn('UTC', lateUtc)).toBe('2026-10-01');
    expect(todayIn('Asia/Kolkata', lateUtc)).toBe('2026-10-02');
  });

  it('adds days across month ends', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('counts age by whether the birthday has passed', () => {
    expect(ageOn('1996-10-02', '2026-10-01')).toBe(29);
    expect(ageOn('1996-10-01', '2026-10-01')).toBe(30);
  });
});

describe('minimum calories', () => {
  it('puts sex "other" midway between female and male, as the app does', () => {
    const t = calculateTargets({ ...base, sex: 'other', weightKg: 45, heightCm: 150, activityLevel: 'sedentary', goalType: 'lose', weeklyPaceKg: 1.5 });
    expect(t.caloriesKcal).toBe(1350);
  });
});
