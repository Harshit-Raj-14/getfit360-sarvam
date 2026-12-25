// Daily target calculation. Every constant is here so the formula can be tuned in one place.

export type Sex = 'male' | 'female' | 'other';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type GoalType = 'lose' | 'maintain' | 'gain' | 'bulk';

export const NUTRITION = {
  activityFactor: { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 },
  // Mifflin-St Jeor constant per sex; 'other' uses the midpoint.
  bmrSexOffset: { male: 5, female: -161, other: -78 },
  kcalPerKgBodyWeight: 7700,
  // "other" sits midway between the two, as its BMR offset does.
  minCalories: { male: 1500, female: 1200, other: 1350 },
  maxWeeklyPaceKg: 1.5,
  proteinGPerKg: 1.6,
  // How the calories are split once protein is set. Checked against the 2023 WHO fat and
  // carbohydrate guideline, the 2015 WHO sugars guideline, ICMR-NIN 2024 and the US ranges
  // (fat 20-35%, protein 10-35%, carbohydrate at least 130 g a day).
  fatShareOfCalories: 0.25,
  /** Fat is lowered towards this when carbohydrate would otherwise fall under minCarbsG. */
  minFatShareOfCalories: 0.2,
  /** A recommended goal never takes more than this share of its calories from protein. */
  maxProteinShareOfCalories: 0.35,
  minCarbsG: 130,
  // Sugar: WHO's "ideally under 5%" of energy, and no more than ICMR-NIN's ~30 g a day.
  sugarShareOfCalories: 0.05,
  maxSugarG: 30,
  // Fibre: 14 g per 1000 kcal (US), but never under WHO's 25 g a day for ages 10 and over.
  fiberGPer1000Kcal: 14,
  minFiberG: 25,
  sodiumMg: 2300,
  // "Bulk up": building muscle with weight training, eating over what is burned on purpose.
  // The numbers are the middle of the ranges in the sports-nutrition literature:
  // - energy: 10 to 20% over maintenance, for a gain of about 0.25 to 0.5% of body weight a
  //   week (Iraki, Fitschen, Espinar & Helms 2019, "Nutrition Recommendations for
  //   Bodybuilders in the Off-Season", Sports 7(7):154).
  // - protein: 1.6 to 2.2 g per kg a day (same review); 1.4 to 2.0 g per kg in the ISSN
  //   position stand on protein and exercise (Jäger et al. 2017). Gains level off at about
  //   1.6 g per kg (Morton et al. 2018, Br J Sports Med), so 2.0 has room to spare.
  // - fat: 0.5 to 1.5 g per kg a day, and the rest of the calories from carbohydrate.
  bulk: { surplusShare: 0.15, proteinGPerKg: 2.0, fatGPerKg: 1.0 },
  /** Bulking is for adults: a growing body is not fed to a surplus and a protein target. */
  bulkMinAge: 18,
} as const;

/** The weight a bulk is expected to add in a week: its daily surplus, turned into kilograms. */
export function bulkWeeklyGainKg(tdee: number): number {
  const kg = (tdee * NUTRITION.bulk.surplusShare * 7) / NUTRITION.kcalPerKgBodyWeight;
  return Math.min(Math.round(kg * 100) / 100, NUTRITION.maxWeeklyPaceKg);
}

export interface TargetInput {
  sex: Sex;
  ageYears: number;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  goalType: GoalType;
  /** Planned change per week; ignored for 'maintain' and for 'bulk', which eats a set share over maintenance. */
  weeklyPaceKg: number;
}

export interface Targets {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number;
  fiberG: number;
  sodiumMg: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Fat and carbohydrate for a day's calories once protein is set: a quarter of the calories
 * from fat and the rest from carbohydrate. When that would leave under 130 g of carbohydrate,
 * fat gives way, down to a fifth of the calories. Whatever protein was set is kept.
 */
export function fatAndCarbs(caloriesKcal: number, proteinG: number): { fatG: number; carbsG: number } {
  const n = NUTRITION;
  const left = caloriesKcal - proteinG * 4;
  const fatKcal = Math.min(
    caloriesKcal * n.fatShareOfCalories,
    Math.max(caloriesKcal * n.minFatShareOfCalories, left - n.minCarbsG * 4),
  );
  const fatG = round1(fatKcal / 9);
  return { fatG, carbsG: round1(Math.max((left - fatG * 9) / 4, 0)) };
}

/** The day's sugar target: 5% of the calories, and no more than 30 g. */
export const sugarTargetG = (caloriesKcal: number) =>
  round1(Math.min((caloriesKcal * NUTRITION.sugarShareOfCalories) / 4, NUTRITION.maxSugarG));

/** The day's fibre target: 14 g per 1000 kcal, and at least 25 g. */
export const fiberTargetG = (caloriesKcal: number) =>
  round1(Math.max((caloriesKcal / 1000) * NUTRITION.fiberGPer1000Kcal, NUTRITION.minFiberG));

export function calculateTargets(input: TargetInput): Targets & { bmr: number; tdee: number } {
  const bmr =
    10 * input.weightKg + 6.25 * input.heightCm - 5 * input.ageYears + NUTRITION.bmrSexOffset[input.sex];
  const tdee = bmr * NUTRITION.activityFactor[input.activityLevel];

  const dailyDelta = (input.weeklyPaceKg * NUTRITION.kcalPerKgBodyWeight) / 7;
  const direction = input.goalType === 'lose' ? -1 : input.goalType === 'gain' ? 1 : 0;
  const bulk = input.goalType === 'bulk';
  const wanted = bulk ? tdee * (1 + NUTRITION.bulk.surplusShare) : tdee + direction * dailyDelta;
  const caloriesKcal = Math.round(Math.max(wanted, NUTRITION.minCalories[input.sex]));

  // Protein from body weight, but no more than 35% of the calories: a heavy person on a small
  // calorie target would otherwise be left with almost no carbohydrate.
  const proteinG = round1(
    Math.min(
      input.weightKg * (bulk ? NUTRITION.bulk.proteinGPerKg : NUTRITION.proteinGPerKg),
      (caloriesKcal * NUTRITION.maxProteinShareOfCalories) / 4,
    ),
  );
  // A bulk sets fat from body weight too; carbohydrate, the fuel for training, takes the rest.
  const bulkFatG = round1(input.weightKg * NUTRITION.bulk.fatGPerKg);
  const { fatG, carbsG } = bulk
    ? { fatG: bulkFatG, carbsG: round1(Math.max((caloriesKcal - proteinG * 4 - bulkFatG * 9) / 4, 0)) }
    : fatAndCarbs(caloriesKcal, proteinG);

  return {
    caloriesKcal,
    proteinG,
    carbsG,
    fatG,
    sugarG: sugarTargetG(caloriesKcal),
    fiberG: fiberTargetG(caloriesKcal),
    sodiumMg: NUTRITION.sodiumMg,
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
  };
}
