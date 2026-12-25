import { describe, expect, it } from 'vitest';
import { categoryOf, dietTypeOf, toProduct } from '../src/lib/productLookup';
import { healthRating, nutriScore } from '../src/lib/rating';

// Typical values per 100 g or 100 ml.
const food = (
  kcal: number,
  protein: number,
  fat: number,
  saturated: number,
  sugar: number,
  fiber: number,
  sodium: number,
  extra: { isBeverage?: boolean; fruitVegPct?: number } = {},
) => ({
  servingGrams: 100,
  caloriesKcal: kcal,
  proteinG: protein,
  fatG: fat,
  saturatedFatG: saturated,
  sugarG: sugar,
  fiberG: fiber,
  sodiumMg: sodium,
  ...extra,
});

const instantNoodles = food(443, 9.7, 17, 8.1, 2.1, 2.9, 1271);
const cola = food(42, 0, 0, 0, 10.6, 0, 4, { isBeverage: true });
const orangeJuice = food(44, 0.7, 0.2, 0, 8.4, 0.2, 1, { isBeverage: true, fruitVegPct: 100 });
const apple = food(52, 0.3, 0.2, 0, 10.4, 2.4, 1, { fruitVegPct: 100 });
const dal = food(90, 4.5, 2.5, 0.8, 1, 3, 225, { fruitVegPct: 60 });
const samosa = food(312, 5, 17.5, 5, 1.9, 3.1, 375, { fruitVegPct: 15 });
const milkChocolate = food(535, 7.5, 30, 18, 52, 2, 80);
const oliveOil = food(884, 0, 100, 14, 0, 0, 0);

describe('nutriScore', () => {
  it('gives the points the published tables give', () => {
    // Noodles: energy 1853 kJ = 5, saturated fat 8.1 g = 8, salt 3.18 g = 15, sugar = 0. Fibre 2.9 g = 0.
    // With 28 points against, protein no longer counts.
    expect(nutriScore(instantNoodles)).toMatchObject({ score: 28, grade: 'E' });
    // Cola: energy 176 kJ = 3, sugar 10.6 g = 9. Drinks have no fibre or fruit here.
    expect(nutriScore(cola)).toMatchObject({ score: 12, grade: 'E' });
    // Juice: energy 184 kJ = 3, sugar 8.4 g = 7, then 6 off for being all fruit.
    expect(nutriScore(orangeJuice)).toMatchObject({ score: 4, grade: 'C' });
    // Apple: sugar 10.4 g = 3, then 5 off for being all fruit.
    expect(nutriScore(apple)).toMatchObject({ score: -2, grade: 'A' });
  });

  it('ranks everyday foods as the label would', () => {
    const grade = (f: ReturnType<typeof food>) => nutriScore(f)!.grade;
    // Dal: energy 1, salt 2, less protein 1 and legumes 1.
    expect(grade(dal)).toBe('B');
    expect(grade(samosa)).toBe('C');
    expect(grade(milkChocolate)).toBe('E');
    // Olive oil is scored as a fat: energy from saturated fat 518 kJ = 4, saturated share 14% = 1.
    // The label gives it a B, olive counting as fruit; from the numbers alone it is a C.
    expect(nutriScore(oliveOil)).toMatchObject({ score: 5, grade: 'C', kind: 'fats' });
  });

  it('scores fats, oils, nuts and seeds on their own scale', () => {
    // Ghee: energy from saturated fat 2257 kJ = 10, saturated share 61% = 9.
    expect(nutriScore({ ...food(900, 0, 99.5, 61, 0, 0, 0), name: 'Desi ghee' })).toMatchObject({ score: 19, grade: 'E', kind: 'fats' });
    // Almonds: 141 kJ from saturated fat = 1, share 7.6% = 0, sugar 1. Protein counts below 7: 7, fibre 5. A from -6.
    expect(nutriScore({ ...food(579, 21.2, 49.9, 3.8, 4.4, 12.5, 1), name: 'Almonds' })).toMatchObject({ score: -10, grade: 'A', kind: 'fats' });
    // A dish named after one is not one.
    expect(nutriScore({ ...food(150, 12, 9, 4, 3, 1, 400), name: 'Butter chicken' })!.kind).toBe('general');
  });

  it('always counts protein for cheese', () => {
    // Cheddar: energy 5, saturated fat 10, salt 7 = 22 against; protein still takes 7 off.
    const cheddar = { ...food(403, 25, 33, 21, 0.5, 0, 621), carbsG: 1.3 };
    expect(nutriScore({ ...cheddar, name: 'Cheddar cheese' })).toMatchObject({ score: 15, grade: 'D', kind: 'cheese' });
    expect(nutriScore(cheddar)).toMatchObject({ score: 22, grade: 'E' });
    // Cheese on top of something else is not cheese.
    expect(nutriScore({ ...food(266, 11, 10, 4.5, 3.6, 2.3, 598), carbsG: 33, name: 'Cheese pizza' })!.kind).toBe('general');
  });

  it('gives red meat at most 2 protein points', () => {
    // Beef: energy 3, saturated fat 5 = 8 against; protein 7 points, capped at 2.
    const beef = food(250, 26, 15, 6, 0, 0, 72);
    expect(nutriScore({ ...beef, name: 'Beef mince' })).toMatchObject({ score: 6, grade: 'C', kind: 'redMeat' });
    expect(nutriScore({ ...beef, name: 'Chicken ham' })).toMatchObject({ score: 1, grade: 'B', kind: 'general' });
  });

  it('judges per 100 g, whatever the serving size', () => {
    const half = { ...instantNoodles, servingGrams: 50, caloriesKcal: 221.5, proteinG: 4.85, fatG: 8.5, saturatedFatG: 4.05, sugarG: 1.05, fiberG: 1.45, sodiumMg: 635.5 };
    expect(nutriScore(half)).toEqual(nutriScore(instantNoodles));
  });

  it('does not guess when a nutrient it needs is missing', () => {
    expect(nutriScore({ ...dal, saturatedFatG: null })).toBeNull();
    expect(nutriScore({ ...dal, sugarG: null })).toBeNull();
    expect(nutriScore({ ...dal, servingGrams: null })).toBeNull();
  });
});

describe('healthRating', () => {
  it('turns the grade into stars', () => {
    expect(healthRating(apple)).toMatchObject({ stars: 5, grade: 'A', source: 'calculated' });
    expect(healthRating(instantNoodles)).toMatchObject({ stars: 1, grade: 'E', source: 'calculated' });
  });

  it('uses the product database grade when there is one', () => {
    // Even with no saturated fat on record, and whatever our own sum would say.
    expect(healthRating({ ...apple, saturatedFatG: null, nutriGrade: 'd' })).toMatchObject({ stars: 2, grade: 'D', source: 'official' });
    expect(healthRating({ ...apple, nutriGrade: 'unknown' })).toMatchObject({ grade: 'A', source: 'calculated' });
  });

  it('scores out of 5 inside the grade, by the points', () => {
    // Apple: -2 points, three fifths of the way down grade A (5 to 4.5).
    expect(healthRating(apple)!.score).toBe(4.7);
    expect(healthRating(dal)!.score).toBeGreaterThanOrEqual(3.6);
    // Noodles: 28 points, just past the middle of grade E (1.4 to 0.3).
    expect(healthRating(instantNoodles)!.score).toBe(0.8);
    expect(healthRating(cola)!.score).toBe(1.2);
    expect(healthRating(orangeJuice)!.score).toBe(3.1);
    // More points against always means a lower score.
    const scores = [apple, dal, samosa, instantNoodles, milkChocolate].map(f => healthRating(f)!.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('keeps an official grade the numbers allow, and drops one they rule out', () => {
    // An apple cannot be a D on these numbers, nor these noodles a B: our own sum stands.
    expect(healthRating({ ...apple, nutriGrade: 'D' })).toMatchObject({ grade: 'A', source: 'calculated' });
    expect(healthRating({ ...instantNoodles, nutriGrade: 'B' })).toMatchObject({ grade: 'E', source: 'calculated' });
    // With the fruit share not on record, a B is within what the numbers allow.
    expect(healthRating({ ...apple, fruitVegPct: null, nutriGrade: 'B' })).toMatchObject({ grade: 'B', source: 'official' });
    // Without the nutrients for our own sum, the middle of the grade.
    expect(healthRating({ ...apple, saturatedFatG: null, nutriGrade: 'C' })!.score).toBe(3);
  });

  it('does not rate a food whose numbers contradict each other', () => {
    expect(healthRating({ ...dal, sugarG: 80, carbsG: 20 })).toBeNull();
    expect(healthRating({ ...dal, saturatedFatG: 50 })).toBeNull();
  });

  it('says why', () => {
    expect(healthRating(instantNoodles)!.highlights).toEqual(expect.arrayContaining(['High in salt', 'High in saturated fat']));
    expect(healthRating(milkChocolate)!.highlights).toContain('High in sugar');
  });

  it('leaves a food unrated when there is not enough to go on', () => {
    expect(healthRating({ ...dal, saturatedFatG: null })).toBeNull();
  });
});

describe('toProduct', () => {
  const nutriments = { 'energy-kcal_100g': 400, proteins_100g: 8, carbohydrates_100g: 60, fat_100g: 14, 'saturated-fat_100g': 6, sugars_100g: 3, salt_100g: 2.5 };

  it('scales label values to one serving and converts salt to sodium', () => {
    const product = toProduct({ code: '8901058000290', product_name: 'Noodles', brands: 'Brand, Other', serving_quantity: 70, nutriments });
    expect(product).toMatchObject({ name: 'Noodles', brand: 'Brand', servingGrams: 70, caloriesKcal: 280, proteinG: 5.6, saturatedFatG: 4.2, sodiumMg: 700, fiberG: null });
  });

  it('keeps the grade and spots drinks', () => {
    const product = toProduct({ code: '1', product_name: 'Cola', nutriments, nutriscore_grade: 'e', categories_tags: ['en:beverages', 'en:sodas'] });
    expect(product).toMatchObject({ nutriGrade: 'E', isBeverage: true });
    expect(toProduct({ code: '1', product_name: 'Biscuit', nutriments, nutriscore_grade: 'unknown' })).toMatchObject({ nutriGrade: null, isBeverage: false });
  });

  it('puts a product on the narrowest shelf that fits', () => {
    expect(categoryOf(['en:snacks', 'en:sweet-snacks', 'en:biscuits-and-cakes', 'en:biscuits'])).toBe('biscuits');
    expect(categoryOf(['en:beverages', 'en:dairies', 'en:milks'])).toBe('dairy');
    expect(categoryOf(['en:beverages', 'en:sodas'])).toBe('drinks');
    expect(categoryOf(['en:plant-based-foods', 'en:pastas', 'en:instant-noodles'])).toBe('instant');
    expect(categoryOf(['en:snacks', 'en:salty-snacks', 'en:chips-and-fries'])).toBe('snacks');
    expect(categoryOf(['en:something-else'])).toBeNull();
    expect(categoryOf(undefined)).toBeNull();
  });

  it('keeps ingredients, additives and the processing level', () => {
    const product = toProduct({
      code: '1',
      product_name: 'Noodles',
      nutriments,
      nova_group: 4,
      additives_tags: ['en:e150d', 'en:e330', 'en:e150d'],
      ingredients_text: ' Wheat flour, palm oil, salt ',
      categories_tags: ['en:noodles'],
    });
    expect(product).toMatchObject({ category: 'instant', novaGroup: 4, additives: ['E150d', 'E330'], ingredients: 'Wheat flour, palm oil, salt' });
    // No ingredients on record: the additives are unknown, not "none".
    expect(toProduct({ code: '1', product_name: 'Noodles', nutriments, nova_group: 9 })).toMatchObject({ category: null, novaGroup: null, additives: null, ingredients: null });
  });

  it('keeps a pack photo only from the product database itself', () => {
    const photo = 'https://images.openfoodfacts.org/images/products/1/front.200.jpg';
    expect(toProduct({ code: '1', product_name: 'Cola', nutriments, image_front_small_url: photo })).toMatchObject({
      imageUrl: photo,
      imageCredit: 'https://world.openfoodfacts.org/product/1',
    });
    expect(toProduct({ code: '1', product_name: 'Cola', nutriments, image_front_small_url: 'https://elsewhere.example/x.jpg' })).toMatchObject({ imageUrl: null, imageCredit: null });
  });

  it('falls back to 100 g and to "as prepared" values', () => {
    const prepared = Object.fromEntries(Object.entries(nutriments).map(([k, v]) => [k.replace('_100g', '_prepared_100g'), v]));
    expect(toProduct({ code: '1', product_name: 'Soup', nutriments: prepared })).toMatchObject({ servingQty: 100, servingUnit: 'g', caloriesKcal: 400 });
  });

  it('drops records without a name or main nutrients, or with impossible values', () => {
    expect(toProduct({ code: '1', nutriments })).toBeNull();
    expect(toProduct({ code: '1', product_name: 'X', nutriments: { 'energy-kcal_100g': 400 } })).toBeNull();
    expect(toProduct({ code: '1', product_name: 'X', nutriments: { ...nutriments, fat_100g: 140 } })).toBeNull();
  });
});

describe('dietTypeOf', () => {
  it('reads the non-veg mark first, then egg, vegan and veg', () => {
    expect(dietTypeOf({ labels_tags: ['en:non-vegetarian'] })).toBe('nonveg');
    expect(dietTypeOf({ ingredients_analysis_tags: ['en:non-vegetarian'] })).toBe('nonveg');
    expect(dietTypeOf({ ingredients_analysis_tags: ['en:vegetarian'], allergens_tags: ['en:eggs'] })).toBe('egg');
    expect(dietTypeOf({ ingredients_analysis_tags: ['en:vegan', 'en:vegetarian'] })).toBe('vegan');
    expect(dietTypeOf({ labels_tags: ['en:vegetarian'], ingredients_analysis_tags: ['en:non-vegan'] })).toBe('veg');
  });

  it('trusts the pack over the ingredients, and says nothing when unsure', () => {
    expect(dietTypeOf({ labels_tags: ['en:vegetarian'], ingredients_analysis_tags: ['en:non-vegetarian'] })).toBe('veg');
    expect(dietTypeOf({ ingredients_analysis_tags: ['en:maybe-vegetarian'] })).toBeNull();
    expect(dietTypeOf({})).toBeNull();
  });
});

describe('allergens of a product', () => {
  const raw = { code: '890', product_name: 'Butter cookies', nutriments: { 'energy-kcal_100g': 500, proteins_100g: 6, carbohydrates_100g: 65, fat_100g: 24 } };

  it('reads allergens and "may contain" traces', () => {
    const product = toProduct({ ...raw, allergens_tags: ['en:milk', 'en:gluten'], traces_tags: ['en:nuts', 'en:unknown'] });
    expect(product?.allergens).toEqual(['milk', 'tree_nut', 'gluten']);
  });

  it('says nothing is known when the pack has no allergens or ingredients on record', () => {
    expect(toProduct(raw)?.allergens).toBeNull();
    expect(toProduct({ ...raw, ingredients_text: 'Sugar, palm oil' })?.allergens).toEqual([]);
  });
});

describe('2023 rules the product database or the ingredients tell us', () => {
  const wholeMilk = { ...food(64, 3.3, 3.6, 2.3, 4.8, 0, 44), name: 'Whole milk', carbsG: 4.8 };
  const dietCola = { ...food(0.4, 0, 0, 0, 0, 0, 10, { isBeverage: true }), name: 'Diet cola' };

  it('scores milk as a drink when the product database says it is one', () => {
    // As a food it would be a B; on the drinks scale whole milk is a C, as Santé publique France grades it.
    expect(nutriScore(wholeMilk)).toMatchObject({ kind: 'general', grade: 'B' });
    expect(nutriScore({ ...wholeMilk, nutriKind: 'drink' })).toMatchObject({ kind: 'drink', score: 3, grade: 'C' });
  });

  it('gives a drink with sweeteners 4 points against, read off its E-numbers or ingredients', () => {
    expect(nutriScore({ ...dietCola, additives: ['E950', 'E955'] })).toMatchObject({ score: 4, grade: 'C' });
    expect(nutriScore({ ...dietCola, ingredients: 'Carbonated water, acidity regulator (338), sweetener (INS 951)' })).toMatchObject({ grade: 'C' });
    expect(nutriScore({ ...dietCola, ingredients: 'Water, steviol glycosides, flavour' })).toMatchObject({ grade: 'C' });
    // Sugar alcohols are not counted, and nothing is added when there are no sweeteners.
    expect(nutriScore({ ...dietCola, additives: ['E968', 'E330'] })).toMatchObject({ score: 0, grade: 'B' });
    // Unknown ingredients: B as worked out, but C is still possible.
    expect(nutriScore(dietCola)).toMatchObject({ grade: 'B', worst: 'C' });
  });

  it('takes water from the product database as an A', () => {
    expect(nutriScore({ ...dietCola, name: 'Aqua minerale', nutriKind: 'water' })).toMatchObject({ grade: 'A' });
    expect(nutriScore({ ...food(0, 0, 0, 0, 0, 0, 1, { isBeverage: true }), name: 'Packaged drinking water' })).toMatchObject({ grade: 'A' });
  });

  it('counts cream and coconut with fats, but not ice cream or coconut water', () => {
    expect(nutriScore({ ...food(250, 2.2, 25, 16, 3.5, 0, 40), name: 'Amul Fresh Cream' })?.kind).toBe('fats');
    expect(nutriScore({ ...food(660, 7, 65, 57, 7, 16, 37), name: 'Desiccated coconut' })?.kind).toBe('fats');
    expect(nutriScore({ ...food(200, 2, 20, 18, 3, 0, 15), name: 'Coconut milk' })?.kind).toBe('fats');
    expect(nutriScore({ ...food(207, 3.5, 11, 7, 21, 0, 80), name: 'Vanilla ice cream' })?.kind).toBe('general');
    expect(nutriScore({ ...food(19, 0.7, 0.2, 0.2, 2.6, 1.1, 105, { isBeverage: true }), name: 'Tender coconut water' })?.kind).toBe('drink');
    expect(nutriScore({ ...food(230, 6, 18, 9, 6, 2, 400), name: 'Malai kofta' })?.kind).toBe('general');
  });

  it('counts olive, avocado and soybean oil as fruit and vegetables, but not a blend', () => {
    expect(nutriScore({ ...oliveOil, name: 'Extra virgin olive oil' })).toMatchObject({ kind: 'fats', grade: 'B' });
    expect(nutriScore({ ...oliveOil, name: 'Olive and rice bran oil blend' })).toMatchObject({ kind: 'fats', grade: 'C' });
  });

  it('reads the scale and fruit share from the product database record', () => {
    const raw = {
      code: '8901262010016',
      product_name: 'Taaza toned milk',
      nutriments: { 'energy-kcal_100g': 58, proteins_100g: 3, carbohydrates_100g: 4.7, fat_100g: 3, 'saturated-fat_100g': 1.9, sugars_100g: 4.7, salt_100g: 0.1 },
      categories_tags: ['en:dairies', 'en:milks'],
      ingredients_text: 'Toned milk',
      nutriscore: { '2023': { category_available: 1, data: { is_beverage: 1, components: { positive: [{ id: 'fruits_vegetables_legumes', value: 0 }] } } } },
    };
    expect(toProduct(raw)).toMatchObject({ nutriKind: 'drink', isBeverage: true, fruitVegPct: 0 });
    expect(toProduct({ ...raw, ingredients_text: undefined })).toMatchObject({ nutriKind: 'drink', fruitVegPct: null });
    expect(toProduct({ ...raw, nutriscore: undefined })).toMatchObject({ nutriKind: null, isBeverage: false });
  });
});

describe('approximate ratings', () => {
  const food = { name: 'Dal tadka', servingGrams: 100, caloriesKcal: 120, proteinG: 6, carbsG: 15, fatG: 4, saturatedFatG: 1.5, sugarG: 1, fiberG: 3.5, sodiumMg: 350 };

  it('marks a food that is not a packaged product as approximate', () => {
    expect(healthRating(food)?.approximate).toBe(true);
  });

  it('does not mark a packaged product, known by its barcode or its shelf', () => {
    expect(healthRating({ ...food, barcode: '8901234567890' })?.approximate).toBe(false);
    expect(healthRating({ ...food, category: 'instant' })?.approximate).toBe(false);
  });
});
