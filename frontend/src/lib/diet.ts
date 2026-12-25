import type { DietPreference, IdeaDiet, MealItem } from '@/api/types';

// Food that does not fit the user's diet: a vegetarian who was served a chicken roll in place
// of a paneer roll is told before the meal is logged, and can still log it.

/**
 * From this sure on, the AI's reading is shown as a warning. Below it the server's prompt
 * already picks the look-alike that fits the diet (see DIET_TIE_BREAK on the server).
 */
const SURE_ENOUGH = 0.75;

/** The kinds of food each diet leaves out. */
const LEAVES_OUT: Record<DietPreference, IdeaDiet[]> = {
  no_preference: [],
  non_vegetarian: [],
  vegetarian: ['egg', 'nonveg'],
  eggetarian: ['nonveg'],
  vegan: ['veg', 'egg', 'nonveg'],
};

export const DIET_NAMES: Record<DietPreference, string> = {
  no_preference: 'any',
  non_vegetarian: 'non-vegetarian',
  vegetarian: 'vegetarian',
  eggetarian: 'eggetarian',
  vegan: 'vegan',
};

/** How a food's own type reads next to its mark, e.g. on its rating page. */
export const DIET_TYPE_LABELS: Record<IdeaDiet, string> = {
  vegan: 'Vegan',
  veg: 'Vegetarian',
  egg: 'Contains egg',
  nonveg: 'Non-vegetarian',
};

/** What an item was found to have that the diet leaves out, in a few words. */
export function clashWords(type: IdeaDiet, diet: DietPreference): string {
  if (type === 'nonveg') return 'Non-veg';
  if (type === 'egg') return 'Contains egg';
  // Only a vegan diet leaves out "veg": milk, paneer, ghee, honey.
  return diet === 'vegan' ? 'Contains dairy' : 'Veg';
}

/**
 * Whether the item is a kind of food the diet leaves out, and sure enough to say so: a food
 * from the list or a pack (no dietConfidence) is on record; the AI must be at least SURE_ENOUGH.
 */
export function clashesWithDiet(item: MealItem, diet: DietPreference | null | undefined): boolean {
  if (!diet || !item.dietType || !LEAVES_OUT[diet].includes(item.dietType)) return false;
  return item.dietConfidence == null || item.dietConfidence >= SURE_ENOUGH;
}

/** A key per food warned about, so closing the warning keeps it closed for those foods. */
export const clashKey = (item: MealItem) => `${item.name}|${item.dietType}`;
