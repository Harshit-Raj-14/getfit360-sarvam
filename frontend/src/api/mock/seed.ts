import type { Food, MealPlan, MealType, PlanItem } from '../types';

// name, serving unit, grams, kcal, protein, carbs, fat, sugar, fibre, sodium
type Row = [string, string, number, number, number, number, number, number, number, number];

const ROWS: Row[] = [
  ['Roti', 'piece', 40, 120, 3.1, 18, 3.7, 0.4, 2.6, 120],
  ['Dal tadka', 'bowl', 200, 180, 9, 24, 5, 2, 6, 420],
  ['Steamed rice', 'bowl', 150, 195, 4, 43, 0.4, 0.1, 0.6, 2],
  ['Boiled egg', 'piece', 50, 78, 6.3, 0.6, 5.3, 0.6, 0, 62],
  ['Banana', 'piece', 118, 105, 1.3, 27, 0.4, 14, 3.1, 1],
  ['Apple', 'piece', 182, 95, 0.5, 25, 0.3, 19, 4.4, 2],
  ['Oats porridge', 'bowl', 240, 160, 6, 27, 3, 1, 4, 115],
  ['Greek yogurt', 'cup', 170, 100, 17, 6, 0.7, 6, 0, 60],
  ['Curd', 'bowl', 150, 98, 5.3, 7, 5, 7, 0, 70],
  ['Paneer', 'serving', 100, 265, 18, 3, 20, 2.6, 0, 20],
  ['Grilled chicken breast', 'serving', 100, 165, 31, 0, 3.6, 0, 0, 74],
  ['Whole milk', 'glass', 250, 150, 8, 12, 8, 12, 0, 105],
  ['Masala chai', 'cup', 150, 90, 2.5, 12, 3, 11, 0, 30],
  ['Black coffee', 'cup', 240, 2, 0.3, 0, 0, 0, 0, 5],
  ['Whole wheat bread', 'slice', 28, 70, 3.6, 12, 1, 1.4, 1.9, 130],
  ['Peanut butter', 'tbsp', 16, 94, 4, 3, 8, 1.5, 1, 73],
  ['Almonds', 'handful', 28, 164, 6, 6, 14, 1.2, 3.5, 0],
  ['Idli', 'piece', 40, 58, 1.6, 12, 0.2, 0.1, 0.5, 130],
  ['Plain dosa', 'piece', 80, 133, 2.7, 23, 3.2, 0.6, 1, 180],
  ['Sambar', 'bowl', 200, 130, 6, 20, 3, 4, 5, 480],
  ['Mixed vegetable sabzi', 'bowl', 150, 140, 4, 14, 8, 5, 5, 380],
  ['Chicken curry', 'bowl', 200, 280, 24, 8, 17, 3, 2, 620],
  ['Garden salad', 'bowl', 150, 60, 2, 10, 1.5, 5, 3, 40],
  ['Poha', 'plate', 200, 250, 5, 45, 6, 3, 3, 400],
  ['Protein shake', 'scoop', 30, 120, 24, 3, 1.5, 2, 0, 130],
  ['Grilled salmon', 'serving', 100, 208, 20, 0, 13, 0, 0, 59],
  ['Avocado toast', 'slice', 90, 190, 5, 18, 11, 1.5, 6, 220],
  ['Pasta', 'bowl', 200, 310, 11, 58, 4, 4, 4, 320],
  ['Orange juice', 'glass', 250, 110, 2, 26, 0.5, 21, 0.5, 2],
  ['Samosa', 'piece', 100, 260, 4, 30, 14, 2, 2.5, 330],
];

// What the health rating needs on top of the rows above and below, per serving: saturated
// fat in grams, whether it is a drink, and the share of fruit, vegetables and legumes (nuts
// included), 0 to 100. Foods not listed here are left unrated.
const RATING: Record<string, [saturatedFatG: number, isBeverage: boolean, fruitVegPct: number]> = {
  Roti: [0.6, false, 0],
  'Dal tadka': [1.5, false, 60],
  'Steamed rice': [0.1, false, 0],
  'Boiled egg': [1.6, false, 0],
  Banana: [0.1, false, 100],
  Apple: [0.1, false, 100],
  'Oats porridge': [0.6, false, 0],
  'Greek yogurt': [0.4, false, 0],
  Curd: [3, false, 0],
  Paneer: [12, false, 0],
  'Grilled chicken breast': [1, false, 0],
  'Whole milk': [4.6, true, 0],
  'Masala chai': [1.8, true, 0],
  'Black coffee': [0, true, 0],
  'Whole wheat bread': [0.2, false, 0],
  'Peanut butter': [1.6, false, 90],
  Almonds: [1.1, false, 100],
  Idli: [0.1, false, 0],
  'Plain dosa': [0.6, false, 0],
  Sambar: [0.5, false, 50],
  'Mixed vegetable sabzi': [1.3, false, 80],
  'Chicken curry': [4.5, false, 15],
  'Garden salad': [0.2, false, 95],
  Poha: [1.2, false, 5],
  'Protein shake': [0.6, false, 0],
  'Grilled salmon': [3, false, 0],
  'Avocado toast': [1.6, false, 40],
  Pasta: [1, false, 10],
  'Orange juice': [0.1, true, 100],
  Samosa: [5, false, 15],
  '2-Minute Masala Noodles': [5.7, false, 0],
  'Parle-G Biscuits': [1.6, false, 0],
  'Masti Buttermilk': [1.6, true, 0],
  'Taaza Toned Milk': [3.8, true, 0],
  'Classic Salted Chips': [3.6, false, 0],
  'Coca-Cola Original': [0, true, 0],
  'Corn Flakes': [0.1, false, 0],
  'Good Day Butter Cookies': [2.8, false, 0],
  'Aloo Bhujia': [3.5, false, 0],
  'Rolled Oats': [0.6, false, 0],
};

// Which demo foods are offered as "What to eat?" ideas: meals (b l d s), diet, quick, minutes.
const IDEAS: Record<string, [meals: string, diet: Food['dietType'], quick: boolean, minutes: number]> = {
  Roti: ['ld', 'vegan', true, 15],
  'Dal tadka': ['ld', 'vegan', true, 25],
  'Steamed rice': ['ld', 'vegan', true, 20],
  'Boiled egg': ['bs', 'egg', true, 10],
  Banana: ['bs', 'vegan', true, 0],
  Apple: ['bs', 'vegan', true, 0],
  'Oats porridge': ['b', 'veg', true, 10],
  'Greek yogurt': ['bs', 'veg', true, 0],
  Curd: ['bls', 'veg', true, 0],
  'Grilled chicken breast': ['ld', 'nonveg', true, 20],
  Almonds: ['s', 'vegan', true, 0],
  Idli: ['bs', 'vegan', false, 30],
  'Plain dosa': ['bd', 'vegan', false, 25],
  Sambar: ['bld', 'vegan', false, 35],
  'Mixed vegetable sabzi': ['ld', 'vegan', true, 25],
  'Chicken curry': ['ld', 'nonveg', false, 40],
  'Garden salad': ['lds', 'vegan', true, 10],
  Poha: ['bs', 'vegan', true, 15],
  'Grilled salmon': ['ld', 'nonveg', true, 20],
  'Avocado toast': ['bs', 'vegan', true, 5],
  Pasta: ['ld', 'veg', true, 25],
  'Whole wheat bread': ['b', 'vegan', true, 0],
  'Rolled Oats': ['b', 'vegan', true, 10],
};
const MEAL_LETTERS: Record<string, MealType> = { b: 'breakfast', l: 'lunch', d: 'dinner', s: 'snack' };

const ratingFields = (name: string) => ({
  saturatedFatG: RATING[name]?.[0] ?? null,
  isBeverage: RATING[name]?.[1] ?? false,
  fruitVegPct: RATING[name]?.[2] ?? null,
  mealTypes: IDEAS[name] ? [...IDEAS[name][0]].map(l => MEAL_LETTERS[l]) : null,
  dietType: IDEAS[name]?.[1] ?? null,
  isEasy: IDEAS[name]?.[2] ?? null,
  prepMinutes: IDEAS[name]?.[3] ?? null,
});

// A few packaged products for the demo's ratings and barcode scanning. Typical label values,
// rounded; the server's list comes from the product database.
// brand, name, barcode, serving unit, grams, kcal, protein, carbs, fat, sugar, fibre, sodium
type ProductRow = [string, string, string, string, number, number, number, number, number, number, number, number];

const PRODUCTS: ProductRow[] = [
  ['Maggi', '2-Minute Masala Noodles', '8901058000290', 'pack', 70, 310, 6.8, 44, 12, 1.5, 2, 890],
  ['Parle', 'Parle-G Biscuits', '8901719134845', 'biscuits (4)', 25, 112, 1.7, 19, 3.3, 6.5, 0.5, 85],
  ['Amul', 'Masti Buttermilk', '8901262150163', 'glass', 200, 60, 3.2, 6, 2.6, 6, 0, 400],
  ['Amul', 'Taaza Toned Milk', '8901262010016', 'glass', 200, 116, 6, 9.4, 6, 9.4, 0, 90],
  ["Lay's", 'Classic Salted Chips', '8901491101837', 'small pack', 25, 136, 1.8, 13, 8.4, 0.3, 1, 150],
  ['Coca-Cola', 'Coca-Cola Original', '5449000000996', 'glass', 250, 110, 0, 27, 0, 27, 0, 10],
  ["Kellogg's", 'Corn Flakes', '8901499010216', 'bowl', 30, 113, 2.2, 26, 0.2, 2.5, 0.8, 220],
  ['Britannia', 'Good Day Butter Cookies', '8901063092730', 'biscuits (3)', 25, 124, 1.7, 16.5, 5.7, 6.5, 0.4, 70],
  ["Haldiram's", 'Aloo Bhujia', '8904004400267', 'handful', 30, 170, 3, 14, 11.5, 0.5, 1.5, 260],
  ['Quaker', 'Rolled Oats', '8901499008480', 'serving', 40, 150, 5, 26, 3, 0.4, 4, 2],
];

// The shelf each demo product sits on and how processed it is (NOVA group 1 to 4). The
// ingredients are kept for a few simple products only; the rest show as "not on record".
const DETAILS: Record<string, { category: Food['category']; novaGroup: number; ingredients?: string; additives?: string[] }> = {
  '2-Minute Masala Noodles': { category: 'instant', novaGroup: 4 },
  'Parle-G Biscuits': { category: 'biscuits', novaGroup: 4 },
  'Masti Buttermilk': { category: 'dairy', novaGroup: 3 },
  'Taaza Toned Milk': { category: 'dairy', novaGroup: 1, ingredients: 'Toned milk.', additives: [] },
  'Classic Salted Chips': { category: 'snacks', novaGroup: 3, ingredients: 'Potato, edible vegetable oil, salt.', additives: [] },
  'Coca-Cola Original': {
    category: 'drinks',
    novaGroup: 4,
    ingredients: 'Carbonated water, sugar, colour (150d), acidity regulator (338), natural flavours, caffeine.',
    additives: ['E150d', 'E338'],
  },
  'Corn Flakes': { category: 'breakfast', novaGroup: 4 },
  'Good Day Butter Cookies': { category: 'biscuits', novaGroup: 4 },
  'Aloo Bhujia': { category: 'snacks', novaGroup: 4 },
  'Rolled Oats': { category: 'breakfast', novaGroup: 1, ingredients: 'Rolled oats.', additives: [] },
};

export const SYSTEM_FOODS: Food[] = [
  ...ROWS.map(
    ([name, unit, grams, kcal, p, c, f, sugar, fiber, sodium], i): Food => ({
      id: `sys-${i + 1}`,
      source: 'system',
      ...ratingFields(name),
      name,
      brand: null,
      servingQty: 1,
      servingUnit: unit,
      servingGrams: grams,
      caloriesKcal: kcal,
      proteinG: p,
      carbsG: c,
      fatG: f,
      sugarG: sugar,
      fiberG: fiber,
      sodiumMg: sodium,
    }),
  ),
  ...PRODUCTS.map(
    ([brand, name, barcode, unit, grams, kcal, p, c, f, sugar, fiber, sodium], i): Food => ({
      id: `prod-${i + 1}`,
      source: 'system',
      ...ratingFields(name),
      category: DETAILS[name]?.category ?? null,
      novaGroup: DETAILS[name]?.novaGroup ?? null,
      ingredients: DETAILS[name]?.ingredients ?? null,
      additives: DETAILS[name]?.additives ?? null,
      name,
      brand,
      barcode,
      servingQty: 1,
      servingUnit: unit,
      servingGrams: grams,
      caloriesKcal: kcal,
      proteinG: p,
      carbsG: c,
      fatG: f,
      sugarG: sugar,
      fiberG: fiber,
      sodiumMg: sodium,
    }),
  ),
];

const byName = (name: string) => SYSTEM_FOODS.find(f => f.name === name)!;

function planItem(mealType: MealType, name: string, quantity: number, dayIndex = 1): PlanItem {
  const f = byName(name);
  const r = (n: number | null | undefined) => Math.round((n ?? 0) * quantity * 10) / 10;
  return {
    id: `tpl-${mealType}-${f.id}-${dayIndex}`,
    foodId: f.id,
    dayIndex,
    mealType,
    name: f.name,
    quantity,
    unit: f.servingUnit,
    grams: r(f.servingGrams),
    caloriesKcal: r(f.caloriesKcal),
    proteinG: r(f.proteinG),
    carbsG: r(f.carbsG),
    fatG: r(f.fatG),
    sugarG: r(f.sugarG),
    fiberG: r(f.fiberG),
    sodiumMg: r(f.sodiumMg),
  };
}

export const TEMPLATE_PLANS: MealPlan[] = [
  {
    id: 'tpl-balanced',
    name: 'Balanced everyday',
    description: 'Around 1,800 kcal. Home-style meals, the same every day.',
    isTemplate: true,
    durationDays: 1,
    isActive: false,
    items: [
      planItem('breakfast', 'Oats porridge', 1),
      planItem('breakfast', 'Banana', 1),
      planItem('breakfast', 'Boiled egg', 2),
      planItem('lunch', 'Roti', 2),
      planItem('lunch', 'Dal tadka', 1),
      planItem('lunch', 'Mixed vegetable sabzi', 1),
      planItem('lunch', 'Curd', 1),
      planItem('snack', 'Almonds', 1),
      planItem('snack', 'Apple', 1),
      planItem('dinner', 'Steamed rice', 1),
      planItem('dinner', 'Chicken curry', 1),
      planItem('dinner', 'Garden salad', 1),
    ],
  },
  {
    id: 'tpl-veg-protein',
    name: 'High-protein vegetarian',
    description: 'Around 1,900 kcal with 110 g protein, no meat or eggs.',
    isTemplate: true,
    durationDays: 1,
    isActive: false,
    items: [
      planItem('breakfast', 'Greek yogurt', 1),
      planItem('breakfast', 'Whole wheat bread', 2),
      planItem('breakfast', 'Peanut butter', 1),
      planItem('lunch', 'Roti', 2),
      planItem('lunch', 'Paneer', 1),
      planItem('lunch', 'Dal tadka', 1),
      planItem('snack', 'Protein shake', 1),
      planItem('snack', 'Almonds', 1),
      planItem('dinner', 'Steamed rice', 1),
      planItem('dinner', 'Dal tadka', 1),
      planItem('dinner', 'Mixed vegetable sabzi', 1),
      planItem('dinner', 'Curd', 1),
    ],
  },
];

/** Meals used to fill the demo history, as [food name, quantity] pairs. */
export const SAMPLE_DAYS: Record<MealType, [string, number][][]> = {
  breakfast: [
    [['Oats porridge', 1], ['Banana', 1]],
    [['Idli', 3], ['Sambar', 1]],
    [['Boiled egg', 2], ['Whole wheat bread', 2], ['Masala chai', 1]],
    [['Poha', 1], ['Masala chai', 1]],
  ],
  lunch: [
    [['Roti', 2], ['Dal tadka', 1], ['Mixed vegetable sabzi', 1]],
    [['Steamed rice', 1], ['Chicken curry', 1], ['Garden salad', 1]],
    [['Roti', 3], ['Paneer', 1], ['Curd', 1]],
  ],
  dinner: [
    [['Steamed rice', 1], ['Dal tadka', 1], ['Curd', 1]],
    [['Grilled chicken breast', 1.5], ['Garden salad', 1], ['Roti', 1]],
    [['Pasta', 1], ['Garden salad', 1]],
    [['Plain dosa', 2], ['Sambar', 1]],
  ],
  snack: [
    [['Almonds', 1], ['Apple', 1]],
    [['Protein shake', 1]],
    [['Samosa', 1], ['Masala chai', 1]],
    [['Greek yogurt', 1]],
  ],
};
