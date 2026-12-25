// Packaged products by barcode, from Open Food Facts (https://world.openfoodfacts.org),
// an open database under the ODbL licence. This is the only file that knows about it:
// swapping the source means replacing these two functions.

import { type Allergen, allergensFromTags } from './health';
import type { NutriKind } from './rating';

const BASE_URL = 'https://world.openfoodfacts.org';
const SEARCH_URL = 'https://search.openfoodfacts.org';
const IMAGE_HOST = 'https://images.openfoodfacts.org/';
const FIELDS =
  'code,product_name,product_name_en,brands,serving_quantity,nutriments,nutriscore_grade,nutriscore,categories_tags,image_front_small_url,nova_group,additives_tags,ingredients_text,ingredients_text_en,labels_tags,ingredients_analysis_tags,allergens_tags,traces_tags';
const USER_AGENT = 'GetFit360/0.1 (nutrition tracker; server lookup)';
const TIMEOUT_MS = 10_000;
const MAX_PAGE_SIZE = 100;
const MAX_SODIUM_MG_PER_100G = 40_000;
const MAX_INGREDIENTS_LENGTH = 2000;
const MAX_ADDITIVES = 40;

export const PRODUCT_CATEGORIES = ['biscuits', 'bakery', 'sweets', 'breakfast', 'instant', 'dairy', 'drinks', 'sauces', 'snacks', 'staples'] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

// The app's shelves, and the product database's category tags that put a product on each.
// The first shelf with a matching tag wins, so the narrower ones come first: a biscuit is
// also a "snack", and flavoured milk is also a "beverage".
const SHELVES: [ProductCategory, string[]][] = [
  ['biscuits', ['en:biscuits', 'en:cookies', 'en:crackers', 'en:biscuits-and-crackers', 'en:rusks']],
  ['bakery', ['en:breads', 'en:cakes', 'en:pastries', 'en:viennoiseries', 'en:biscuits-and-cakes']],
  ['sweets', ['en:chocolates', 'en:candies', 'en:confectioneries', 'en:ice-creams', 'en:frozen-desserts', 'en:desserts', 'en:cocoa-and-its-products', 'en:sweet-snacks']],
  ['breakfast', ['en:breakfast-cereals', 'en:breakfasts', 'en:mueslis', 'en:spreads', 'en:jams', 'en:honeys']],
  ['instant', ['en:instant-noodles', 'en:noodles', 'en:pastas', 'en:meals', 'en:soups']],
  ['dairy', ['en:dairies', 'en:eggs', 'en:milk-substitutes']],
  ['drinks', ['en:beverages']],
  ['sauces', ['en:sauces', 'en:condiments', 'en:pickles', 'en:groceries']],
  ['snacks', ['en:salty-snacks', 'en:chips-and-fries', 'en:appetizers', 'en:snacks']],
  ['staples', ['en:cereals-and-potatoes', 'en:legumes-and-their-products', 'en:nuts-and-their-products', 'en:seeds', 'en:fats', 'en:dried-fruits', 'en:spices']],
];

/** The shelf a product belongs on, from the product database's category tags; null when none fits. */
export function categoryOf(tags: string[] | undefined): ProductCategory | null {
  if (!tags?.length) return null;
  const have = new Set(tags);
  return SHELVES.find(([, shelfTags]) => shelfTags.some(t => have.has(t)))?.[0] ?? null;
}

/** "en:e150d" as it is printed on a pack: "E150d". */
const eNumber = (tag: string) => {
  const code = tag.replace(/^[a-z]{2}:/, '');
  return code.charAt(0).toUpperCase() + code.slice(1).toLowerCase();
};

export interface Product {
  barcode: string;
  name: string;
  brand: string | null;
  servingQty: number;
  servingUnit: string;
  servingGrams: number;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number | null;
  fiberG: number | null;
  sodiumMg: number | null;
  saturatedFatG: number | null;
  /** Open Food Facts' own Nutri-Score grade, A to E; null when it has not graded the product. */
  nutriGrade: string | null;
  /** The Nutri-Score scale Open Food Facts puts it on; null when it has not worked one out. */
  nutriKind: NutriKind | null;
  /** Share of fruit, vegetables and legumes, as Open Food Facts reads it off the ingredients; null when not known. */
  fruitVegPct: number | null;
  isBeverage: boolean;
  category: ProductCategory | null;
  /** NOVA group: 1 unprocessed, 2 cooking ingredient, 3 processed, 4 ultra-processed. */
  novaGroup: number | null;
  /** E-numbers, e.g. "E150d". Null when the ingredients are not on record, so "none" is not confused with "unknown". */
  additives: string[] | null;
  ingredients: string | null;
  /** vegan, veg, egg or nonveg, from the pack or its ingredients; null when not known. */
  dietType: 'vegan' | 'veg' | 'egg' | 'nonveg' | null;
  /** Allergens on the pack, "may contain" included; null when not on record. */
  allergens: Allergen[] | null;
  /** A photo of the front of the pack, and the product's page, which credits it. */
  imageUrl: string | null;
  imageCredit: string | null;
}

interface RawProduct {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  /** A comma-separated list from the product API, a list from the search service. */
  brands?: string | string[];
  serving_quantity?: number | string;
  nutriments?: Record<string, unknown>;
  /** a to e, or "unknown" / "not-applicable". */
  nutriscore_grade?: string;
  /** Open Food Facts' own Nutri-Score working, by version. */
  nutriscore?: { '2023'?: { category_available?: number; data?: NutriscoreData } };
  categories_tags?: string[];
  image_front_small_url?: string;
  nova_group?: number | string;
  additives_tags?: string[];
  ingredients_text?: string;
  ingredients_text_en?: string;
  /** What the pack says of itself, e.g. "en:vegetarian", "en:non-vegetarian", "en:vegan". */
  labels_tags?: string[];
  /** Worked out from the ingredients, e.g. "en:non-vegetarian", "en:maybe-vegan". */
  ingredients_analysis_tags?: string[];
  allergens_tags?: string[];
  /** "May contain": traces from shared factory lines. */
  traces_tags?: string[];
}

/**
 * Whether a pack is vegan, vegetarian, has egg or is non-vegetarian, as the green and brown
 * marks on Indian packs sort it. What the pack says comes first, then what its ingredients
 * show; null when neither is known (a "maybe" is not known). Egg counts apart: Indian packs
 * with egg carry the brown mark, though egg is vegetarian in Open Food Facts' own sense.
 */
export function dietTypeOf(raw: Pick<RawProduct, 'labels_tags' | 'ingredients_analysis_tags' | 'allergens_tags'>): 'vegan' | 'veg' | 'egg' | 'nonveg' | null {
  const has = (tags: string[] | undefined, ...want: string[]) => !!tags?.some(t => want.includes(t));
  const labels = raw.labels_tags;
  const analysis = raw.ingredients_analysis_tags;
  if (has(labels, 'en:non-vegetarian', 'en:non-veg', 'en:brown-dot') || (!has(labels, 'en:vegetarian', 'en:vegan') && has(analysis, 'en:non-vegetarian'))) {
    return 'nonveg';
  }
  if (has(raw.allergens_tags, 'en:eggs')) return 'egg';
  if (has(labels, 'en:vegan') || has(analysis, 'en:vegan')) return 'vegan';
  if (has(labels, 'en:vegetarian', 'en:green-dot') || has(analysis, 'en:vegetarian')) return 'veg';
  return null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The parts of Open Food Facts' 2023 Nutri-Score working the rating uses. */
interface NutriscoreData {
  is_beverage?: number;
  is_water?: number;
  is_cheese?: number;
  is_fat_oil_nuts_seeds?: number;
  is_red_meat_product?: number;
  components?: { positive?: { id: string; value?: number | null }[] };
}

/**
 * Which Nutri-Score scale Open Food Facts puts a product on, and its share of fruit, vegetables
 * and legumes, from its 2023 working. It knows things a name does not: that milk is scored as a
 * drink, that a spread is mostly nuts. The share is kept only when the ingredients are on record,
 * as it is read off them; without them Open Food Facts counts it as none.
 */
export function nutriscoreFacts(raw: Pick<RawProduct, 'nutriscore'>, hasIngredients: boolean): { nutriKind: NutriKind | null; fruitVegPct: number | null } {
  const working = raw.nutriscore?.['2023'];
  const data = working?.data;
  if (!data || working.category_available === 0) return { nutriKind: null, fruitVegPct: null };
  const nutriKind: NutriKind = data.is_water
    ? 'water'
    : data.is_beverage
      ? 'drink'
      : data.is_fat_oil_nuts_seeds
        ? 'fats'
        : data.is_cheese
          ? 'cheese'
          : data.is_red_meat_product
            ? 'redMeat'
            : 'general';
  const share = data.components?.positive?.find(c => c.id === 'fruits_vegetables_legumes')?.value;
  const fruitVegPct = hasIngredients && typeof share === 'number' && share >= 0 && share <= 100 ? Math.round(share) : null;
  return { nutriKind, fruitVegPct };
}

/**
 * Turns one Open Food Facts record into a food, per serving (per 100 g when the pack
 * gives no serving size). Null when the name or the main nutrients are missing.
 */
export function toProduct(raw: RawProduct): Product | null {
  const name = (raw.product_name_en || raw.product_name || '').trim();
  const n = raw.nutriments ?? {};
  // Some products only carry the "as prepared" values.
  const per100 = (key: string): number | null => {
    const value = Number(n[`${key}_100g`] ?? n[`${key}_prepared_100g`]);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };

  const kcal = per100('energy-kcal');
  const protein = per100('proteins');
  const carbs = per100('carbohydrates');
  const fat = per100('fat');
  if (!raw.code || !name || kcal === null || protein === null || carbs === null || fat === null) return null;
  // Some records have the barcode typed in as the name.
  if (/^\d+$/.test(name)) return null;
  // More than 100 g of anything in 100 g, or more energy than pure fat, is a data-entry mistake.
  if (kcal > 900 || protein > 100 || carbs > 100 || fat > 100) return null;
  const sugar = per100('sugars');
  const fiber = per100('fiber');
  const saturated = per100('saturated-fat');
  if ((sugar ?? 0) > 100 || (fiber ?? 0) > 100) return null;

  const serving = Number(raw.serving_quantity);
  const grams = Number.isFinite(serving) && serving >= 5 && serving <= 1000 ? serving : 100;
  const scale = (value: number | null) => (value === null ? null : round1((value * grams) / 100));
  const sodiumG = per100('sodium');
  const saltG = per100('salt');
  const sodiumMgPer100 = sodiumG !== null ? sodiumG * 1000 : saltG !== null ? saltG * 400 : null;
  // Pure salt is about 39,000 mg of sodium per 100 g; anything above was typed in the wrong unit.
  if ((sodiumMgPer100 ?? 0) > MAX_SODIUM_MG_PER_100G) return null;
  const nova = Number(raw.nova_group);
  const ingredients = (raw.ingredients_text_en || raw.ingredients_text || '').trim();
  const { nutriKind, fruitVegPct } = nutriscoreFacts(raw, !!ingredients);

  return {
    barcode: raw.code,
    name: name.slice(0, 200),
    brand: (Array.isArray(raw.brands) ? raw.brands[0] : raw.brands?.split(',')[0])?.trim().slice(0, 100) || null,
    servingQty: grams === 100 ? 100 : 1,
    servingUnit: grams === 100 ? 'g' : 'serving',
    servingGrams: round1(grams),
    caloriesKcal: scale(kcal)!,
    proteinG: scale(protein)!,
    carbsG: scale(carbs)!,
    fatG: scale(fat)!,
    sugarG: scale(sugar),
    fiberG: scale(fiber),
    sodiumMg: scale(sodiumMgPer100),
    saturatedFatG: saturated !== null && saturated <= fat ? scale(saturated) : null,
    nutriGrade: /^[a-e]$/i.test(raw.nutriscore_grade ?? '') ? raw.nutriscore_grade!.toUpperCase() : null,
    nutriKind,
    fruitVegPct,
    // Open Food Facts' Nutri-Score counts milk as a drink, though its shelf is dairy.
    isBeverage: nutriKind ? nutriKind === 'drink' || nutriKind === 'water' : (raw.categories_tags?.includes('en:beverages') ?? false),
    category: categoryOf(raw.categories_tags),
    novaGroup: Number.isInteger(nova) && nova >= 1 && nova <= 4 ? nova : null,
    // The additives are read off the ingredients, so without ingredients an empty list means nothing.
    additives: ingredients ? [...new Set((raw.additives_tags ?? []).map(eNumber))].slice(0, MAX_ADDITIVES) : null,
    ingredients: ingredients ? ingredients.slice(0, MAX_INGREDIENTS_LENGTH) : null,
    dietType: dietTypeOf(raw),
    // Only known when the pack's allergens or ingredients are on record: an empty list then means none.
    allergens: raw.allergens_tags?.length || raw.traces_tags?.length || ingredients ? allergensFromTags(raw.allergens_tags, raw.traces_tags) : null,
    // Only photos from the product database's own image host are kept.
    imageUrl: raw.image_front_small_url?.startsWith(IMAGE_HOST) ? raw.image_front_small_url : null,
    imageCredit: raw.image_front_small_url?.startsWith(IMAGE_HOST) ? `${BASE_URL}/product/${raw.code}` : null,
  };
}

async function getJson(path: string, baseUrl = BASE_URL, timeoutMs = TIMEOUT_MS): Promise<any> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts answered ${res.status}`);
  return res.json();
}

/** Null when the barcode is unknown or the product has no usable nutrition data. */
export async function lookupBarcode(barcode: string, timeoutMs = TIMEOUT_MS): Promise<Product | null> {
  const json = await getJson(`/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}`, BASE_URL, timeoutMs);
  return json?.product ? toProduct({ ...json.product, code: json.product.code ?? barcode }) : null;
}

/** The search service returns at most 10,000 products for one query and ordering. */
export const PRODUCT_SEARCH_PAGES = 10_000 / MAX_PAGE_SIZE;

/**
 * One page of the products sold in a country (its English name, e.g. "india"), in the given
 * order (a field name, with "-" in front for descending). Null past the last page. Used by
 * the seed script.
 */
export async function searchProducts(country: string, sortBy: string, page: number, filter?: string): Promise<Product[] | null> {
  const query = new URLSearchParams({
    // `filter` replaces the country with any search the product database understands, e.g. brands_tags:"amul".
    q: filter ?? `countries_tags:"en:${country}"`,
    sort_by: sortBy,
    page: String(page),
    page_size: String(MAX_PAGE_SIZE),
    fields: FIELDS,
  });
  const json = await getJson(`/search?${query}`, SEARCH_URL);
  const hits: RawProduct[] = json?.hits ?? [];
  if (hits.length === 0) return null;
  return hits.map(toProduct).filter((p): p is Product => p !== null);
}
