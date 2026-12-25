// How much of a packaged food people eat at one go. Most packs in the catalogue are stored
// per 100 g, because that is what the label and the product database give; nobody eats
// 100 g of butter or 100 g of chips' worth of ketchup. These are everyday household
// amounts, not figures from the pack: the app shows them as "typical serving", next to the
// per 100 g values and never in place of them.

export interface TypicalServing {
  /** Grams, or millilitres for a drink. */
  amount: number;
  unit: 'g' | 'ml';
  /** e.g. "1 glass" or "2 slices". */
  label: string;
}

interface ServedFood {
  name: string;
  category?: string | null;
  isBeverage?: boolean | null;
  barcode?: string | null;
  brand?: string | null;
  servingQty?: number | string | null;
  servingUnit?: string | null;
}

const serving = (amount: number, label: string, unit: 'g' | 'ml' = 'g'): TypicalServing => ({ amount, unit, label });

// The first rule whose words are in the name wins, so the narrower ones come first.
const BY_NAME: [RegExp, TypicalServing][] = [
  [/\b(ghee)\b/i, serving(5, '1 teaspoon')],
  [/\b(oil)\b/i, serving(10, '2 teaspoons')],
  [/\b(peanut butter|almond butter|nut butter|cashew butter)\b/i, serving(16, '1 tablespoon')],
  [/\b(butter|margarine)\b/i, serving(10, '2 teaspoons')],
  [/\b(honey|jam|marmalade|preserve|chocolate spread|hazelnut spread|spread)\b/i, serving(15, '1 tablespoon')],
  [/\b(ketchup|sauce|mayonnaise|mayo|chutney|pickle|achaar|achar|dip|dressing|mustard)\b/i, serving(15, '1 tablespoon')],
  [/\b(paneer|tofu)\b/i, serving(50, '4 to 5 cubes')],
  [/\b(cheese slice|slices)\b/i, serving(20, '1 slice')],
  [/\b(cheese)\b/i, serving(25, '1 small piece')],
  [/\b(curd|dahi|yogh?urt|yogurt)\b/i, serving(100, '1 small cup')],
  [/\b(ice cream|kulfi|frozen dessert)\b/i, serving(65, '1 scoop')],
  [/\b(instant noodles|noodles|ramen)\b/i, serving(70, '1 pack')],
  [/\b(pasta|macaroni|vermicelli)\b/i, serving(60, '1 bowl, uncooked weight')],
  [/\b(bread|bun|pav)\b/i, serving(50, '2 slices')],
  [/\b(rusk|toast)\b/i, serving(20, '2 rusks')],
  [/\b(biscuit|biscuits|cookie|cookies|cracker|crackers|marie|bourbon)\b/i, serving(30, 'about 4 biscuits')],
  [/\b(cake|muffin|brownie)\b/i, serving(40, '1 piece')],
  [/\b(chocolate|candy|toffee)\b/i, serving(25, 'a few squares')],
  [/\b(muesli|granola|corn flakes|cornflakes|flakes|cereal|oats|oatmeal|porridge|dalia)\b/i, serving(40, '1 bowl, dry weight')],
  [/\b(chips|crisps|wafers|namkeen|bhujia|sev|mixture|kurkure|puffs|popcorn|nachos|makhana)\b/i, serving(30, 'a small bowl')],
  [/\b(almonds?|cashews?|pistachios?|walnuts?|peanuts?|nuts|seeds|raisins|dates|dry fruits?|trail mix)\b/i, serving(30, 'a small handful')],
  [/\b(rice|atta|flour|dal|lentils?|besan|suji|rava|poha|quinoa|millet)\b/i, serving(50, '1 serving, uncooked weight')],
  [/\b(sugar|jaggery|salt)\b/i, serving(5, '1 teaspoon')],
  [/\b(rasgulla|gulab jamun|laddu|ladoo|barfi|halwa|soan papdi|peda|mithai)\b/i, serving(40, '1 piece')],
];

const BY_CATEGORY: Record<string, TypicalServing> = {
  biscuits: serving(30, 'about 4 biscuits'),
  snacks: serving(30, 'a small bowl'),
  sweets: serving(30, '1 small piece'),
  breakfast: serving(40, '1 bowl, dry weight'),
  instant: serving(70, '1 pack'),
  bakery: serving(50, '2 slices'),
  sauces: serving(15, '1 tablespoon'),
};

/**
 * The typical serving of a packaged food that is stored per 100 g or 100 ml, or null when
 * the food already has a real serving (a bowl, a piece) or nothing sensible can be said.
 */
export function typicalServing(food: ServedFood): TypicalServing | null {
  const per100 = Number(food.servingQty) === 100 && (food.servingUnit === 'g' || food.servingUnit === 'ml');
  if (!per100 || !(food.barcode || food.brand)) return null;
  const drink = !!food.isBeverage || food.category === 'drinks';
  if (drink) {
    // Powders and concentrates are flagged as drinks too; a glass of the powder is not a serving.
    if (/\b(powder|mix|concentrate|syrup|squash|sharbat|premix|tea|coffee)\b/i.test(food.name)) return null;
    return serving(200, '1 glass', 'ml');
  }
  if (/\b(milk|lassi|buttermilk|chaas|milkshake|kefir)\b/i.test(food.name) && !/\b(powder|chocolate bar|biscuit|cake|bread|rusk)\b/i.test(food.name)) {
    return serving(200, '1 glass', 'ml');
  }
  // A bar, a sachet or a cup is eaten whole, and how big it is differs from pack to pack.
  if (/\b(bar|bars|sachet|cup noodles|protein|whey|supplement)\b/i.test(food.name)) return null;
  for (const [words, amount] of BY_NAME) if (words.test(food.name)) return amount;
  return (food.category && BY_CATEGORY[food.category]) || null;
}
