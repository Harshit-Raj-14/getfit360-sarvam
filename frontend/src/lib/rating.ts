import type { Food, HealthRating, NutriGrade } from '@/api/types';

// The same Nutri-Score rules as the server (server/src/lib/rating.ts), used by the demo
// backend. When the app talks to the server, the server's ratings are the ones shown.

type RatedFood = Pick<
  Food,
  | 'servingGrams'
  | 'caloriesKcal'
  | 'proteinG'
  | 'fatG'
  | 'saturatedFatG'
  | 'sugarG'
  | 'fiberG'
  | 'sodiumMg'
  | 'isBeverage'
  | 'fruitVegPct'
  | 'nutriGrade'
  | 'barcode'
  | 'category'
>;

const KJ_PER_KCAL = 4.184;
const STARS: Record<NutriGrade, number> = { A: 5, B: 4, C: 3, D: 2, E: 1 };

const above = (value: number, thresholds: number[]) => thresholds.filter(t => value > t).length;
const steps = (step: number, count: number) => Array.from({ length: count }, (_, i) => Math.round(step * (i + 1) * 1000) / 1000);

// 2023 thresholds, per 100 g or 100 ml.
const ENERGY_KJ = steps(335, 10);
const SUGAR_G = [3.4, 6.8, 10, 14, 17, 20, 24, 27, 31, 34, 37, 41, 44, 48, 51];
const SATURATED_FAT_G = steps(1, 10);
const SALT_G = steps(0.2, 20);
const PROTEIN_G = [2.4, 4.8, 7.2, 9.6, 12, 14, 17];
const FIBER_G = [3.0, 4.1, 5.2, 6.3, 7.4];
const DRINK_ENERGY_KJ = [30, 90, 150, 210, 240, 270, 300, 330, 360, 390];
const DRINK_SUGAR_G = [0.5, 2, 3.5, 5, 6, 7, 8, 9, 10, 11];
const DRINK_PROTEIN_G = [1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3.0];
const PROTEIN_IGNORED_FROM = 11;

// Each grade's slice of the 0-to-5 scale: [fewest points, most points, score at fewest, score at most].
type Band = [best: number, worst: number, top: number, bottom: number];
const FOOD_BANDS: Record<NutriGrade, Band> = {
  A: [-5, 0, 5, 4.5],
  B: [1, 2, 4.3, 3.6],
  C: [3, 10, 3.4, 2.5],
  D: [11, 18, 2.4, 1.5],
  E: [19, 35, 1.4, 0.3],
};
const DRINK_BANDS: Record<NutriGrade, Band> = {
  A: [0, 0, 5, 5], // only water
  B: [-4, 2, 4.4, 3.5],
  C: [3, 6, 3.4, 2.5],
  D: [7, 9, 2.4, 1.5],
  E: [10, 20, 1.4, 0.3],
};

/** Where a food sits in its grade's slice; the middle of it when the points are unknown. */
function scoreOutOf5(grade: NutriGrade, points: number | null, drink: boolean): number {
  const [best, worst, top, bottom] = (drink ? DRINK_BANDS : FOOD_BANDS)[grade];
  const share = points === null ? 0.5 : worst === best ? 0 : Math.min(1, Math.max(0, (points - best) / (worst - best)));
  return Math.round((top - share * (top - bottom)) * 10) / 10;
}

const fruitPoints = (pct: number, drink: boolean) => (pct > 80 ? (drink ? 6 : 5) : pct > 60 ? (drink ? 4 : 2) : pct > 40 ? (drink ? 2 : 1) : 0);

function gradeOf(score: number, drink: boolean): NutriGrade {
  if (drink) return score <= 2 ? 'B' : score <= 6 ? 'C' : score <= 9 ? 'D' : 'E'; // only water is A
  return score <= 0 ? 'A' : score <= 2 ? 'B' : score <= 10 ? 'C' : score <= 18 ? 'D' : 'E';
}

function nutriScore(food: RatedFood): { score: number; grade: NutriGrade } | null {
  if (!food.servingGrams || food.servingGrams <= 0) return null;
  if (food.saturatedFatG == null || food.sugarG == null || food.sodiumMg == null) return null;
  const per100 = (value: number | null | undefined) => ((value ?? 0) * 100) / food.servingGrams!;

  const drink = !!food.isBeverage;
  const against =
    above(per100(food.caloriesKcal) * KJ_PER_KCAL, drink ? DRINK_ENERGY_KJ : ENERGY_KJ) +
    above(per100(food.sugarG), drink ? DRINK_SUGAR_G : SUGAR_G) +
    above(per100(food.saturatedFatG), SATURATED_FAT_G) +
    above((per100(food.sodiumMg) * 2.5) / 1000, SALT_G);
  const proteinPoints = above(per100(food.proteinG), drink ? DRINK_PROTEIN_G : PROTEIN_G);
  const countsProtein = drink || against < PROTEIN_IGNORED_FROM;

  const score =
    against - above(per100(food.fiberG), FIBER_G) - fruitPoints(food.fruitVegPct ?? 0, drink) - (countsProtein ? proteinPoints : 0);
  return { score, grade: gradeOf(score, drink) };
}

function highlights(food: RatedFood): string[] {
  if (!food.servingGrams || food.servingGrams <= 0) return [];
  const per100 = (value: number | null | undefined) => ((value ?? 0) * 100) / food.servingGrams!;
  const scale = food.isBeverage ? 0.5 : 1;
  const out: string[] = [];
  if (per100(food.sugarG) >= 22.5 * scale) out.push('High in sugar');
  if (per100(food.sodiumMg) >= 600 * scale) out.push('High in salt');
  if (per100(food.saturatedFatG) >= 5 * scale) out.push('High in saturated fat');
  if (!food.isBeverage && per100(food.caloriesKcal) >= 400) out.push('Very calorie-dense');
  if (per100(food.proteinG) >= 12) out.push('High in protein');
  if (per100(food.fiberG) >= 6) out.push('High in fibre');
  return out;
}

/** Null when there is neither a grade from the product database nor enough data to work one out. */
export function healthRating(food: RatedFood): HealthRating | null {
  const official = food.nutriGrade?.trim().toUpperCase();
  const calculated = nutriScore(food);
  // As on the server: our own sum first, the product database's grade only when there is none.
  const fromDatabase = !calculated && !!official && official in STARS;
  const grade = calculated?.grade ?? (fromDatabase ? (official as NutriGrade) : undefined);
  if (!grade) return null;
  return {
    score: scoreOutOf5(grade, calculated?.score ?? null, !!food.isBeverage),
    stars: STARS[grade],
    grade,
    source: fromDatabase ? 'official' : 'calculated',
    // Not a packaged product: rated from typical values, as on the server.
    approximate: !food.barcode && !food.category,
    highlights: highlights(food),
  };
}
