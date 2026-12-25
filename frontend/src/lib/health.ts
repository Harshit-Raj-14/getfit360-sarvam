import type { Allergen, Food, HealthConcern, HealthCondition, HealthLevel, MealItem, Profile } from '@/api/types';
import { clashesWithDiet, clashKey, clashWords } from './diet';

// Food allergies and health levels the user tells us about, and the warnings they lead to
// before a meal is logged: the same way as food that does not fit the user's diet. A warning
// never stops a meal: the user can always log it. The same keys are on the server (lib/health.ts).

export const ALLERGEN_OPTIONS: { value: Allergen; label: string; emoji: string }[] = [
  { value: 'milk', label: 'Milk & dairy', emoji: '🥛' },
  { value: 'egg', label: 'Egg', emoji: '🥚' },
  { value: 'peanut', label: 'Peanuts', emoji: '🥜' },
  { value: 'tree_nut', label: 'Tree nuts', emoji: '🌰' },
  { value: 'gluten', label: 'Gluten (wheat)', emoji: '🌾' },
  { value: 'soy', label: 'Soy', emoji: '🫘' },
  { value: 'fish', label: 'Fish', emoji: '🐟' },
  { value: 'shellfish', label: 'Shellfish', emoji: '🦐' },
  { value: 'sesame', label: 'Sesame', emoji: '⚪' },
  { value: 'mustard', label: 'Mustard', emoji: '🟡' },
  { value: 'sulphite', label: 'Sulphites', emoji: '🍷' },
  { value: 'celery', label: 'Celery', emoji: '🥬' },
];

export const ALLERGEN_LABELS = Object.fromEntries(ALLERGEN_OPTIONS.map(a => [a.value, a.label])) as Record<Allergen, string>;

export const CONDITION_OPTIONS: { value: HealthCondition; label: string; emoji: string; hint: string }[] = [
  { value: 'bloodPressure', label: 'Blood pressure', emoji: '🩺', hint: 'High: we point out salty food' },
  { value: 'bloodSugar', label: 'Blood sugar', emoji: '🩸', hint: 'High: we point out sugary and fast carbs' },
  { value: 'cholesterol', label: 'Cholesterol', emoji: '🫀', hint: 'High: we point out food rich in saturated fat' },
  { value: 'uricAcid', label: 'Uric acid', emoji: '🦴', hint: 'High: we point out purine-rich food, like red meat' },
];

export const LEVELS: HealthLevel[] = ['low', 'normal', 'high'];

/** The concerns that matter at each high level. Low levels do not lead to warnings. */
const WATCH_WHEN_HIGH: Record<HealthCondition, HealthConcern[]> = {
  bloodPressure: ['high_sodium'],
  bloodSugar: ['high_sugar', 'high_gi'],
  cholesterol: ['high_sat_fat'],
  uricAcid: ['high_purine'],
};

export const CONCERN_WORDS: Record<HealthConcern, string> = {
  high_sodium: 'High in salt',
  high_sugar: 'High in sugar',
  high_gi: 'Raises blood sugar fast',
  high_sat_fat: 'High in saturated fat',
  high_purine: 'High in purines',
};

/** The level a concern matters for, in words: "high blood pressure". */
export const CONCERN_FOR: Record<HealthConcern, string> = {
  high_sodium: 'high blood pressure',
  high_sugar: 'high blood sugar',
  high_gi: 'high blood sugar',
  high_sat_fat: 'high cholesterol',
  high_purine: 'high uric acid',
};

/** From the food's own numbers, per item as logged: about a quarter of a day's salt, or of added sugar. */
const SALTY_MG = 600;
const SUGARY_G = 15;
/** Saturated fat in a serving of a food from the list or a pack. */
const FATTY_G = 5;

/** What a food from the list or a pack carries, from its numbers, for the item made from it. */
export function foodConcerns(food: Food): HealthConcern[] {
  return food.saturatedFatG != null && food.saturatedFatG >= FATTY_G ? ['high_sat_fat'] : [];
}

/** What an item carries: what the AI read, and what its numbers show at the amount logged. */
function concernsOf(item: MealItem): Set<HealthConcern> {
  const out = new Set(item.concerns ?? []);
  if ((item.sodiumMg ?? 0) >= SALTY_MG) out.add('high_sodium');
  if ((item.sugarG ?? 0) >= SUGARY_G) out.add('high_sugar');
  return out;
}

export type WarningKind = 'allergy' | 'diet' | 'health';

export interface FoodWarning {
  kind: WarningKind;
  item: MealItem;
  /** In a few words, for a chip: "Peanuts", "Non-veg", "High in salt". */
  words: string;
  /** For a health warning: the level it matters for, e.g. "high blood pressure". */
  forLevel?: string;
  /** One per food and reason, so a warning closed stays closed. */
  key: string;
}

/** Allergies first: they are the most serious. */
const ORDER: WarningKind[] = ['allergy', 'diet', 'health'];

/** Everything in a meal the user should know before logging it, given what they told us. */
export function mealWarnings(items: MealItem[], profile: Pick<Profile, 'dietPreference' | 'allergies' | 'healthConditions'> | null | undefined): FoodWarning[] {
  if (!profile) return [];
  const allergies = new Set(profile.allergies ?? []);
  const watch = new Set(
    Object.entries(profile.healthConditions ?? {}).flatMap(([cond, level]) => (level === 'high' ? WATCH_WHEN_HIGH[cond as HealthCondition] : [])),
  );
  const out: FoodWarning[] = [];
  for (const item of items) {
    for (const allergen of item.allergens ?? []) {
      if (allergies.has(allergen)) out.push({ kind: 'allergy', item, words: ALLERGEN_LABELS[allergen], key: `allergy|${item.name}|${allergen}` });
    }
    if (clashesWithDiet(item, profile.dietPreference)) {
      out.push({ kind: 'diet', item, words: clashWords(item.dietType!, profile.dietPreference), key: `diet|${clashKey(item)}` });
    }
    for (const concern of concernsOf(item)) {
      if (watch.has(concern)) {
        out.push({ kind: 'health', item, words: CONCERN_WORDS[concern], forLevel: CONCERN_FOR[concern], key: `health|${item.name}|${concern}` });
      }
    }
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}
