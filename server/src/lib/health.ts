// Food allergies and health levels the user tells us about at onboarding, and what a food can
// carry that matters for them. The app warns before a meal is logged; it never decides for
// the user. The same keys are in the app (frontend/src/lib/health.ts).

/** The common food allergens: the ones food labels in India, the EU and the US must name. */
export const ALLERGENS = ['milk', 'egg', 'peanut', 'tree_nut', 'gluten', 'soy', 'fish', 'shellfish', 'sesame', 'mustard', 'sulphite', 'celery'] as const;
export type Allergen = (typeof ALLERGENS)[number];

/** Health levels asked about, each low, normal or high. */
export const CONDITIONS = ['bloodPressure', 'bloodSugar', 'cholesterol', 'uricAcid'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const LEVELS = ['low', 'normal', 'high'] as const;
export type Level = (typeof LEVELS)[number];
export type HealthConditions = Partial<Record<Condition, Level>>;

/** What a food can carry that matters for a health level. */
export const CONCERNS = ['high_sodium', 'high_sugar', 'high_gi', 'high_sat_fat', 'high_purine'] as const;
export type Concern = (typeof CONCERNS)[number];

/** Allergens and conditions in words, for the AI. */
export const ALLERGEN_WORDS: Record<Allergen, string> = {
  milk: 'milk and dairy',
  egg: 'egg',
  peanut: 'peanuts',
  tree_nut: 'tree nuts (cashew, almond, walnut, pistachio)',
  gluten: 'gluten (wheat, barley, rye, maida, atta, suji)',
  soy: 'soy',
  fish: 'fish',
  shellfish: 'shellfish (prawns, crab, lobster)',
  sesame: 'sesame (til)',
  mustard: 'mustard',
  sulphite: 'sulphites',
  celery: 'celery',
};

export const CONDITION_WORDS: Record<Condition, string> = {
  bloodPressure: 'blood pressure',
  bloodSugar: 'blood sugar',
  cholesterol: 'cholesterol',
  uricAcid: 'uric acid',
};

/** Keeps only known words, each once: what the AI or a product database says is cleaned with it. */
export function onlyKnown<T extends string>(known: readonly T[], values: unknown): T[] {
  if (!Array.isArray(values)) return [];
  const words = values.map(v => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : ''));
  return known.filter(k => words.includes(k));
}

/**
 * Open Food Facts' allergen tags ("en:milk", "en:nuts", "en:gluten", ...) as the app's allergens.
 * Traces ("may contain") count too: for someone with an allergy they matter.
 */
const OFF_ALLERGENS: Record<string, Allergen> = {
  'en:milk': 'milk',
  'en:eggs': 'egg',
  'en:peanuts': 'peanut',
  'en:nuts': 'tree_nut',
  'en:gluten': 'gluten',
  'en:soybeans': 'soy',
  'en:fish': 'fish',
  'en:crustaceans': 'shellfish',
  'en:molluscs': 'shellfish',
  'en:sesame-seeds': 'sesame',
  'en:mustard': 'mustard',
  'en:sulphur-dioxide-and-sulphites': 'sulphite',
  'en:celery': 'celery',
};

export function allergensFromTags(...tagLists: (string[] | undefined)[]): Allergen[] {
  const found = new Set(tagLists.flatMap(tags => (tags ?? []).map(t => OFF_ALLERGENS[t]).filter(Boolean)));
  return ALLERGENS.filter(a => found.has(a));
}
