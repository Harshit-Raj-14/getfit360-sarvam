// Nutrient totals, used by meals and dashboards.

export const NUTRIENT_KEYS = ['caloriesKcal', 'proteinG', 'carbsG', 'fatG', 'sugarG', 'fiberG', 'sodiumMg'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
export type Totals = Record<NutrientKey, number>;

type NutrientValues = { [K in NutrientKey]?: number | null };

const round1 = (n: number) => Math.round(n * 10) / 10;

export function emptyTotals(): Totals {
  return { caloriesKcal: 0, proteinG: 0, carbsG: 0, fatG: 0, sugarG: 0, fiberG: 0, sodiumMg: 0 };
}

export function sumTotals(rows: NutrientValues[]): Totals {
  const totals = emptyTotals();
  for (const row of rows) {
    for (const key of NUTRIENT_KEYS) totals[key] += row[key] ?? 0;
  }
  for (const key of NUTRIENT_KEYS) totals[key] = round1(totals[key]);
  return totals;
}

/** target − consumed per nutrient; null where there is no target. */
export function remaining(targets: NutrientValues, consumed: Totals): Record<NutrientKey, number | null> {
  const out = {} as Record<NutrientKey, number | null>;
  for (const key of NUTRIENT_KEYS) {
    const target = targets[key];
    out[key] = target == null ? null : round1(target - consumed[key]);
  }
  return out;
}
