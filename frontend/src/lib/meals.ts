import type { Ionicons } from '@expo/vector-icons';
import type { ActivityLevel, DietPreference, GoalType, MealTimes, MealType, Metric, NutrientKey, Sex } from '@/api/types';
import type { ColorName } from '@/theme';
import type { Region } from './countries';

type Icon = keyof typeof Ionicons.glyphMap;

export const MEAL_TYPES: { value: MealType; label: string; icon: Icon }[] = [
  { value: 'breakfast', label: 'Breakfast', icon: 'sunny-outline' },
  { value: 'lunch', label: 'Lunch', icon: 'restaurant-outline' },
  { value: 'dinner', label: 'Dinner', icon: 'moon-outline' },
  { value: 'snack', label: 'Snacks', icon: 'cafe-outline' },
];

/** How a day's calories are shared between its meals, for each meal's own budget. */
export const MEAL_SHARE: Record<MealType, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 };

export const mealLabel =(t: MealType) => MEAL_TYPES.find(m => m.value === t)!.label;

/** Before this hour it is still last night: the day's last meal, not its first. */
const NIGHT_ENDS_HOUR = 4;

/**
 * The meal it is time for now, going by the user's own meal times: each meal runs from
 * halfway since the one before it to halfway to the one after. With lunch at 13:00 and
 * snacks at 17:00, the afternoon turns from lunch to snacks at 15:00.
 */
export function mealOfTheMoment(times: MealTimes, now = new Date()): MealType {
  const meals = (Object.keys(times) as MealType[])
    .flatMap(meal => {
      const [h, m] = (times[meal] ?? '').split(':').map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? [{ meal, at: h * 60 + m }] : [];
    })
    .sort((a, b) => a.at - b.at);
  if (meals.length === 0) return 'breakfast';

  const minute = now.getHours() * 60 + now.getMinutes();
  if (minute < NIGHT_ENDS_HOUR * 60) return meals[meals.length - 1].meal;
  let current = meals[0].meal;
  for (let i = 1; i < meals.length; i++) {
    if (minute >= (meals[i - 1].at + meals[i].at) / 2) current = meals[i].meal;
  }
  return current;
}

export const METRICS: { value: Metric; key: NutrientKey; label: string; unit: string; color: ColorName }[] = [
  { value: 'calories', key: 'caloriesKcal', label: 'Calories', unit: 'kcal', color: 'calories' },
  { value: 'protein', key: 'proteinG', label: 'Protein', unit: 'g', color: 'protein' },
  { value: 'carbs', key: 'carbsG', label: 'Carbs', unit: 'g', color: 'carbs' },
  { value: 'fat', key: 'fatG', label: 'Fat', unit: 'g', color: 'fat' },
  { value: 'sugar', key: 'sugarG', label: 'Sugar', unit: 'g', color: 'sugar' },
  { value: 'fiber', key: 'fiberG', label: 'Fibre', unit: 'g', color: 'fiber' },
  { value: 'sodium', key: 'sodiumMg', label: 'Sodium', unit: 'mg', color: 'sodium' },
];

export const SEXES: { value: Sex; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
];

export const ACTIVITY_LEVELS: { value: ActivityLevel; label: string; hint: string }[] = [
  { value: 'sedentary', label: 'Mostly sitting', hint: 'Desk job, little exercise' },
  { value: 'light', label: 'Lightly active', hint: 'Light exercise 1–3 days a week' },
  { value: 'moderate', label: 'Moderately active', hint: 'Exercise 3–5 days a week' },
  { value: 'active', label: 'Very active', hint: 'Hard exercise 6–7 days a week' },
  { value: 'very_active', label: 'Athlete', hint: 'Physical job or training twice a day' },
];

export const DIETS: { value: DietPreference; label: string }[] = [
  { value: 'no_preference', label: 'No preference' },
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'eggetarian', label: 'Vegetarian + eggs' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'non_vegetarian', label: 'Non-vegetarian' },
];

export const CUISINES: { value: string; label: string; examples: string }[] = [
  { value: 'north_indian', label: 'North Indian', examples: 'Roti, sabzi, dal, paratha, rajma chawal' },
  { value: 'south_indian', label: 'South Indian', examples: 'Idli, dosa, sambar, curd rice, upma' },
  { value: 'west_indian', label: 'Gujarati and Maharashtrian', examples: 'Poha, thepla, dhokla, pav bhaji' },
  { value: 'east_indian', label: 'Bengali and East Indian', examples: 'Fish curry and rice, luchi, momos' },
  { value: 'indo_chinese', label: 'Indo-Chinese', examples: 'Noodles, fried rice, manchurian' },
  { value: 'chinese', label: 'Chinese', examples: 'Stir-fries, dumplings, congee, steamed fish' },
  { value: 'japanese', label: 'Japanese', examples: 'Sushi, ramen, miso soup, rice bowls' },
  { value: 'korean', label: 'Korean', examples: 'Bibimbap, kimchi, grilled meats, stews' },
  { value: 'southeast_asian', label: 'Thai and South-East Asian', examples: 'Curries, pho, satay, nasi goreng' },
  { value: 'middle_eastern', label: 'Middle Eastern', examples: 'Hummus, kebabs, falafel, shawarma, pilaf' },
  { value: 'mediterranean', label: 'Mediterranean', examples: 'Grilled fish, salads, olives, lentil soup' },
  { value: 'italian', label: 'Italian', examples: 'Pasta, pizza, risotto' },
  { value: 'continental', label: 'European', examples: 'Grilled chicken, salads, sandwiches, soups' },
  { value: 'american', label: 'American', examples: 'Burgers, grilled chicken, eggs, oatmeal' },
  { value: 'mexican', label: 'Mexican and Latin American', examples: 'Tacos, beans and rice, arepas, ceviche' },
  { value: 'african', label: 'African', examples: 'Jollof rice, injera, stews, grilled fish' },
];

const INDIAN = ['north_indian', 'south_indian', 'west_indian', 'east_indian', 'indo_chinese'];

// What people in each part of the world mostly eat, most likely first. Anything not named
// follows in the order above.
const CUISINES_FIRST: Record<Region, string[]> = {
  south_asia: [...INDIAN, 'chinese', 'italian', 'continental'],
  east_asia: ['chinese', 'japanese', 'korean', 'southeast_asian', 'italian'],
  southeast_asia: ['southeast_asian', 'chinese', 'japanese', 'korean', 'north_indian'],
  middle_east: ['middle_eastern', 'mediterranean', 'north_indian', 'italian', 'continental'],
  europe: ['continental', 'italian', 'mediterranean', 'middle_eastern', 'north_indian'],
  north_america: ['american', 'mexican', 'italian', 'chinese', 'mediterranean'],
  latin_america: ['mexican', 'american', 'italian', 'mediterranean', 'continental'],
  africa: ['african', 'middle_eastern', 'mediterranean', 'continental', 'north_indian'],
  oceania: ['continental', 'american', 'italian', 'chinese', 'southeast_asian'],
};

/** The cuisines, with the ones most eaten where the user lives first. */
export function cuisinesFor(region: Region | null) {
  const first = region ? CUISINES_FIRST[region] : INDIAN;
  return [
    ...first.map(v => CUISINES.find(c => c.value === v)!),
    ...CUISINES.filter(c => !first.includes(c.value)),
  ];
}

/** Health habits the user can say matter to them; the first few are suggested from their goal. */
export const HEALTH_HABITS: { value: string; label: string }[] = [
  { value: 'more_protein', label: 'Eat more protein' },
  { value: 'plan_meals', label: 'Plan more meals' },
  { value: 'meal_prep', label: 'Meal prep and cook' },
  { value: 'more_fiber', label: 'Eat more fibre' },
  { value: 'move_more', label: 'Move more' },
  { value: 'workout_more', label: 'Work out more' },
  { value: 'track_nutrients', label: 'Track nutrients' },
  { value: 'track_calories', label: 'Track calories' },
  { value: 'track_macros', label: 'Track macros' },
  { value: 'eat_mindfully', label: 'Eat mindfully' },
  { value: 'balanced_diet', label: 'Eat a balanced diet' },
  { value: 'whole_foods', label: 'Eat whole foods' },
  { value: 'more_vegetables', label: 'Eat more vegetables' },
  { value: 'more_fruit', label: 'Eat more fruit' },
  { value: 'less_sugar', label: 'Cut down on sugar' },
  { value: 'more_water', label: 'Drink more water' },
  { value: 'sleep', label: 'Prioritise sleep' },
  { value: 'other', label: 'Something else' },
  { value: 'not_sure', label: "I'm not sure" },
];

/** The habits that help most with each goal, shown first as "Recommended for you". */
export const RECOMMENDED_HABITS: Record<GoalType, string[]> = {
  lose: ['track_calories', 'more_protein', 'more_fiber', 'move_more', 'less_sugar', 'more_water'],
  maintain: ['balanced_diet', 'plan_meals', 'more_vegetables', 'move_more', 'eat_mindfully', 'sleep'],
  gain: ['more_protein', 'plan_meals', 'meal_prep', 'workout_more', 'track_macros', 'sleep'],
  bulk: ['workout_more', 'more_protein', 'track_macros', 'meal_prep', 'plan_meals', 'sleep'],
};

export const GOAL_TYPES: { value: GoalType; label: string; hint: string; icon: Icon }[] = [
  { value: 'lose', label: 'Lose weight', hint: 'Eat a little under what you burn', icon: 'trending-down' },
  { value: 'maintain', label: 'Maintain weight', hint: 'Stay where you are', icon: 'remove' },
  { value: 'gain', label: 'Gain weight', hint: 'Eat a little over what you burn', icon: 'trending-up' },
  { value: 'bulk', label: 'Bulk up', hint: 'Build muscle with gym training: more calories and much more protein', icon: 'barbell' },
];

/** GetFit 360 is for adults: under 18 is a child under India's data protection law, which needs a parent's consent. The server checks it too. */
export const MIN_AGE = 18;

/** Bulking is offered to adults only; the server refuses it for anyone younger. */
export const BULK_MIN_AGE = 18;

export const PACES = [
  { value: 0.25, label: 'Gentle' },
  { value: 0.5, label: 'Steady' },
  { value: 0.75, label: 'Fast' },
];
