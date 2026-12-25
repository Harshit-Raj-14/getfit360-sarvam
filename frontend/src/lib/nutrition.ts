import type { ActivityLevel, Food, GoalType, MealItem, Nutrients, NutrientKey, Sex } from '@/api/types';
import { foodConcerns } from './health';

export const NUTRIENT_KEYS: NutrientKey[] = [
  'caloriesKcal',
  'proteinG',
  'carbsG',
  'fatG',
  'sugarG',
  'fiberG',
  'sodiumMg',
];

export const ZERO: Nutrients = {
  caloriesKcal: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  sugarG: 0,
  fiberG: 0,
  sodiumMg: 0,
};

export function sumNutrients(items: Nutrients[]): Nutrients {
  const out: Nutrients = { ...ZERO };
  for (const item of items) for (const k of NUTRIENT_KEYS) out[k] = (out[k] ?? 0) + (item[k] ?? 0);
  for (const k of NUTRIENT_KEYS) out[k] = round1(out[k] ?? 0);
  return out;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** A food's name with its brand in front, unless the name already starts with it ("Maggi Maggi noodles"). */
export function foodLabel(f: Pick<Food, 'name' | 'brand'>): string {
  return f.brand && !f.name.toLowerCase().startsWith(f.brand.toLowerCase()) ? `${f.brand} ${f.name}` : f.name;
}

/** One serving of a food, as a line of a meal. */
export function foodToItem(f: Food): MealItem {
  return {
    foodId: f.id,
    name: foodLabel(f),
    quantity: f.servingQty,
    unit: f.servingUnit,
    grams: f.servingGrams,
    caloriesKcal: f.caloriesKcal,
    proteinG: f.proteinG,
    carbsG: f.carbsG,
    fatG: f.fatG,
    sugarG: f.sugarG,
    fiberG: f.fiberG,
    sodiumMg: f.sodiumMg,
    dietType: f.dietType ?? null,
    allergens: f.allergens ?? null,
    concerns: foodConcerns(f),
  };
}

/** Scale an item's nutrients when its quantity changes. */
export function scaleItem<T extends MealItem>(item: T, quantity: number): T {
  const f = item.quantity > 0 ? quantity / item.quantity : 1;
  const out = { ...item, quantity };
  for (const k of NUTRIENT_KEYS) {
    const v = item[k];
    if (v != null) out[k] = round1(v * f);
  }
  if (item.grams != null) out.grams = round1(item.grams * f);
  return out;
}

const ACTIVITY_FACTOR: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

/** The least the app will suggest eating in a day. */
export const MIN_CALORIES: Record<Sex, number> = { male: 1500, female: 1200, other: 1350 };

export interface TargetInput {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  goalType: GoalType;
  weeklyPaceKg: number;
}

/** Calories burned in a day: the resting need (Mifflin-St Jeor) times the activity factor. */
export function dailyEnergyKcal(i: Pick<TargetInput, 'sex' | 'age' | 'heightCm' | 'weightKg' | 'activityLevel'>): number {
  const sexOffset = i.sex === 'male' ? 5 : i.sex === 'female' ? -161 : -78;
  const bmr = 10 * i.weightKg + 6.25 * i.heightCm - 5 * i.age + sexOffset;
  return bmr * ACTIVITY_FACTOR[i.activityLevel];
}

// "Bulk up", as on the server (server/src/lib/nutrition.ts, where the sources are named):
// 15% over what is burned, 2 g of protein and 1 g of fat per kg, the rest from carbohydrate.
const BULK_SURPLUS = 0.15;
const BULK_PROTEIN_G_PER_KG = 2;
const BULK_FAT_G_PER_KG = 1;

// How the calories are split once protein is set, as on the server (server/src/lib/nutrition.ts,
// where the sources are named).
const FAT_SHARE = 0.25;
const MIN_FAT_SHARE = 0.2;
export const MAX_PROTEIN_SHARE = 0.35;
export const MIN_CARBS_G = 130;

/**
 * Fat and carbohydrate for a day's calories once protein is set: a quarter of the calories
 * from fat and the rest from carbohydrate. When that would leave under 130 g of carbohydrate,
 * fat gives way, down to a fifth of the calories. Whatever protein was set is kept.
 */
/** `round`: whole grams for the dietitian sheet; tenths (round1) for a goal, as the server saves it. */
export function fatAndCarbs(caloriesKcal: number, proteinG: number, round: (n: number) => number = Math.round): { fatG: number; carbsG: number } {
  const left = caloriesKcal - proteinG * 4;
  const fatKcal = Math.min(caloriesKcal * FAT_SHARE, Math.max(caloriesKcal * MIN_FAT_SHARE, left - MIN_CARBS_G * 4));
  const fatG = round(fatKcal / 9);
  return { fatG, carbsG: Math.max(0, round((left - fatG * 9) / 4)) };
}

/** The day's sugar target: 5% of the calories (WHO), and no more than 30 g (ICMR-NIN). */
export const sugarTargetG = (caloriesKcal: number, round: (n: number) => number = Math.round) => round(Math.min((caloriesKcal * 0.05) / 4, 30));

/** The day's fibre target: 14 g per 1000 kcal, and at least WHO's 25 g. */
export const fiberTargetG = (caloriesKcal: number, round: (n: number) => number = Math.round) => round(Math.max((caloriesKcal / 1000) * 14, 25));

/** The weight a bulk is expected to add in a week, from the calories burned in a day. */
export const bulkWeeklyGainKg = (tdee: number) => Math.min(Math.round(((tdee * BULK_SURPLUS * 7) / 7700) * 100) / 100, 1.5);

/**
 * Same formulas as the server (docs/03-lld.md §7). Used for the onboarding preview
 * and by the mock API; the server's numbers are the ones that get saved.
 */
export function calculateTargets(i: TargetInput): Nutrients {
  const tdee = dailyEnergyKcal(i);
  const dailyDelta = (i.weeklyPaceKg * 7700) / 7;
  const bulk = i.goalType === 'bulk';
  const raw = bulk ? tdee * (1 + BULK_SURPLUS) : i.goalType === 'lose' ? tdee - dailyDelta : i.goalType === 'gain' ? tdee + dailyDelta : tdee;
  // To the nearest kcal, as the server saves it, so the preview is the goal the user then sees.
  const calories = Math.round(Math.max(raw, MIN_CALORIES[i.sex]));

  // Protein from body weight, but no more than 35% of the calories. Grams to 0.1, as the server.
  const proteinG = round1(Math.min((bulk ? BULK_PROTEIN_G_PER_KG : 1.6) * i.weightKg, (calories * MAX_PROTEIN_SHARE) / 4));
  const bulkFatG = round1(BULK_FAT_G_PER_KG * i.weightKg);
  const { fatG, carbsG } = bulk
    ? { fatG: bulkFatG, carbsG: Math.max(0, round1((calories - proteinG * 4 - bulkFatG * 9) / 4)) }
    : fatAndCarbs(calories, proteinG, round1);

  return {
    caloriesKcal: calories,
    proteinG,
    carbsG,
    fatG,
    sugarG: sugarTargetG(calories, round1),
    fiberG: fiberTargetG(calories, round1),
    sodiumMg: 2300,
  };
}
