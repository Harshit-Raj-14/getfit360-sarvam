import { SYSTEM_FOODS } from '../db/seed/systemFoods';

// Asked twice about the same meal, Sarvam 105B names the same foods in the same amounts but
// works out their calories afresh: 2 idli and sambar came to anything from 190 to 270. So for
// everyday foods the AI says what was eaten and how much, and the numbers come from the app's
// own list (db/seed/systemFoods.ts). Anything not in it keeps the AI's numbers.

type Food = (typeof SYSTEM_FOODS)[number];

const chai = SYSTEM_FOODS.find(food => food.name === 'Chai with milk and sugar')!;
/** The list's tea less its 10 g of sugar: asked for this one, the AI often gave more than for sweet tea. */
const CHAI_NO_SUGAR: Food = { ...chai, name: 'Chai without sugar', caloriesKcal: 35, carbsG: 1, sugarG: 0 };

/** Other names for a food in the list. Only names that can mean nothing else: "butter roti" is not a roti. */
const ALSO: Record<string, string[]> = {
  'Roti / Chapati': ['roti', 'chapati', 'chapatti', 'phulka', 'roti chapati', 'chapati roti', 'wheat roti', 'tawa roti'],
  'Plain paratha': ['paratha'],
  'Aloo paratha': ['potato paratha'],
  Puri: ['poori'],
  'Steamed rice': ['rice', 'white rice', 'boiled rice', 'chawal', 'bhat'],
  'Curd rice': ['thayir sadam', 'dahi rice'],
  'Veg biryani': ['vegetable biryani'],
  'Dal tadka': ['dal', 'daal', 'toor dal', 'moong dal', 'yellow dal', 'dal fry', 'arhar dal', 'dal curry'],
  'Dal makhani': ['dal makhni'],
  Rajma: ['rajma curry', 'rajma masala'],
  Chole: ['chana masala', 'chole masala', 'chickpea curry'],
  Sambar: ['sambhar', 'sambaar'],
  'Mixed veg sabzi': ['mixed vegetable sabzi', 'mix veg', 'mixed veg', 'mixed vegetable curry'],
  'Bhindi masala': ['bhindi', 'bhindi sabzi'],
  Idli: ['idly', 'rice idli'],
  'Plain dosa': ['dosa'],
  'Medu vada': ['medu wada', 'vada'],
  'Coconut chutney': ['nariyal chutney'],
  Upma: ['rava upma', 'uppma'],
  'Besan chilla': ['besan cheela', 'chilla'],
  Samosa: ['aloo samosa', 'potato samosa'],
  'Boiled egg': ['egg boiled', 'hard boiled egg'],
  'Chicken curry': ['chicken gravy'],
  'Butter chicken': ['murgh makhani'],
  'Fish curry': ['macher jhol', 'machher jhol', 'fish gravy'],
  Curd: ['dahi', 'yogurt', 'yoghurt', 'curd dahi', 'dahi curd'],
  'Toned milk': ['milk'],
  'Chai with milk and sugar': ['chai', 'tea', 'masala chai', 'milk tea', 'chai tea', 'tea with milk and sugar'],
  'Chai without sugar': ['chai no sugar', 'tea without sugar', 'tea no sugar', 'sugar free chai', 'sugarless chai', 'unsweetened chai', 'unsweetened tea'],
  'Sweet lassi': ['lassi'],
  'Buttermilk (chaas)': ['buttermilk', 'chaas', 'chhaas', 'chaach', 'chhachh', 'mattha'],
  Almonds: ['almond', 'badam'],
};
/** Counted by the egg in the list, so "2 omelettes" and "a 2 egg omelette" cannot be told apart. */
const NOT_BY_NAME = new Set(['Omelette (2 eggs)', 'Egg curry (2 eggs)']);

/** Words that do not change what a food is. */
const FILLER = /\b(plain|homemade|home made|cooked|steamed|fresh|indian|simple)\b/g;
const singular = (word: string) => (word.length > 3 ? word.replace(/([^s])s$/, '$1') : word);
const key = (name: string) => {
  const words = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  return (words.replace(FILLER, ' ').trim() || words).split(/\s+/).filter(Boolean).map(singular).join(' ');
};

const byName = new Map<string, Food>();
for (const food of [...SYSTEM_FOODS, CHAI_NO_SUGAR]) {
  if (NOT_BY_NAME.has(food.name)) continue;
  for (const name of [food.name, ...(ALSO[food.name] ?? [])]) byName.set(key(name), food);
}

const GRAMS: Record<string, number> = { g: 1, gm: 1, gram: 1, ml: 1, millilitre: 1, milliliter: 1, kg: 1000, l: 1000, litre: 1000, liter: 1000, tbsp: 15, tablespoon: 15, tsp: 5, teaspoon: 5 };
const DRINK_ML: Record<string, number> = { cup: 150, glass: 250 };
const BOWLS = ['bowl', 'katori', 'cup'];
/** A small bowl beside the meal, not a bowlful. */
const CHUTNEY_BOWL_G = 60;

/** How many of the list's servings an amount is, or null when the words do not say. */
function servings(food: Food, quantity: number, unit: string, grams: number | null): number | null {
  const said = singular(unit.trim().toLowerCase());
  const own = food.servingUnit;
  const one = quantity / food.servingQty;
  if (GRAMS[said]) return (quantity * GRAMS[said]) / food.servingGrams;
  if (said === own) return one;
  if (said === 'serving') return quantity;
  if (food.isBeverage && DRINK_ML[said]) return (quantity * DRINK_ML[said]) / food.servingGrams;
  if (food.name === 'Coconut chutney' && BOWLS.includes(said)) return (quantity * CHUTNEY_BOWL_G) / food.servingGrams;
  // A katori, a bowl and a cup of dal are one thing said three ways, and a plate holds more.
  if (own === 'bowl' && BOWLS.includes(said)) return one;
  if (own === 'bowl' && said === 'plate') return one * 1.5;
  if (own === 'plate' && BOWLS.includes(said)) return one / 1.5;
  return grams ? grams / food.servingGrams : null;
}

const NUTRIENTS = ['caloriesKcal', 'proteinG', 'carbsG', 'fatG', 'sugarG', 'fiberG', 'sodiumMg'] as const;
type Item = { name: string; quantity: number; unit: string; grams: number | null } & Record<(typeof NUTRIENTS)[number], number>;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The item with the list's numbers for its amount, or as it was when the list does not have it. */
export function withKnownNumbers<T extends Item>(item: T): T {
  const food = byName.get(key(item.name));
  const count = food && servings(food, item.quantity, item.unit, item.grams);
  if (!food || !count) return item;
  const numbers = Object.fromEntries(NUTRIENTS.map(n => [n, round1(food[n] * count)]));
  return { ...item, ...numbers, grams: round1(food.servingGrams * count) };
}
