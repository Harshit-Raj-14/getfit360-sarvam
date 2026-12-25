// Health rating of a food: its Nutri-Score grade (A to E), shown as a score out of 5.
//
// Nutri-Score is the front-of-pack label developed by Santé publique France and used in
// several European countries. We work it out here with the published 2023 rules
// ("calculated"), per 100 g or 100 ml. It needs saturated fat, sugar and sodium. A packaged
// product without them takes the grade Open Food Facts has worked out ("official"); any other
// food without them is not rated rather than guessed at. A food whose numbers contradict
// each other (dataProblem) is not rated either.
//
// A food that is not a packaged product is rated too, but marked approximate (HealthRating).
// How processed a food is (NOVA) is not part of the score: the app shows it beside it.
//
// The score out of 5 is the grade with the Nutri-Score points filling in the decimals: each
// grade owns a slice of the scale (A is 4.5 to 5, E is 0.3 to 1.4) and the points say where
// in the slice the food sits.
//
// The 2023 rules have their own scales for three kinds of food. A packaged product carries the
// kind Open Food Facts gave it (nutriKind); any other food is told from its name and numbers
// (kindOf):
// - fats, oils, nuts and seeds (cream and coconut too): energy from saturated fat and the
//   share of the fat that is saturated count instead of energy and saturated fat; protein
//   counts below 7 points against; and the grades are cut at -6, 2, 10 and 18. Olive, avocado
//   and soybean oil count as fruit and vegetables.
// - cheese: protein always counts.
// - red meat: protein gives at most 2 points.
// A drink with non-nutritive sweeteners gets 4 points against, read off its E-numbers or
// ingredients; when neither is on record, see nutriScore's worst grade.
// Checked against Santé publique France's Q&A of March 2025 and Open Food Facts' Nutriscore.pm.
// The app has an older copy of this code in frontend/src/lib/rating.ts, for demo mode only.

export type NutriGrade = 'A' | 'B' | 'C' | 'D' | 'E';

export interface RatedFood {
  servingGrams?: number | null;
  caloriesKcal: number;
  proteinG: number;
  fatG: number;
  /** Used only to check the numbers against each other. */
  carbsG?: number | null;
  /** Used only to tell plain water from other drinks with no calories. */
  name?: string | null;
  saturatedFatG?: number | null;
  sugarG?: number | null;
  fiberG?: number | null;
  sodiumMg?: number | null;
  /** Drinks, including milk, are scored on a stricter scale. */
  isBeverage?: boolean | null;
  /** Share of fruit, vegetables and legumes, 0 to 100. */
  fruitVegPct?: number | null;
  /** The grade from the product database, when it has one. Used only when ours cannot be worked out. */
  nutriGrade?: string | null;
  /** The Nutri-Score scale the product database puts it on (NUTRI_KINDS). Beats our guess from the name. */
  nutriKind?: string | null;
  /** E-numbers and the ingredients list, for sweeteners in a drink. Null when not on record. */
  additives?: string[] | null;
  ingredients?: string | null;
  /** A packaged product has one or the other; see `approximate`. */
  barcode?: string | null;
  category?: string | null;
}

/** The scales a product database can put a product on; water is a drink that is always an A. */
export const NUTRI_KINDS = ['drink', 'water', 'fats', 'cheese', 'redMeat', 'general'] as const;
export type NutriKind = (typeof NUTRI_KINDS)[number];
const isNutriKind = (kind: string | null | undefined): kind is NutriKind => (NUTRI_KINDS as readonly string[]).includes(kind ?? '');

export interface HealthRating {
  /** 0 to 5, in tenths. Higher is healthier. */
  score: number;
  /** 5 for grade A down to 1 for grade E. */
  stars: number;
  grade: NutriGrade;
  /** "official": from the product database. "calculated": worked out here from the nutrients. */
  source: 'official' | 'calculated';
  /**
   * True for a food that is not a packaged product (no barcode, no shelf): a home-cooked dish,
   * a restaurant dish or a loose food rated from typical values. Nutri-Score is made for packaged
   * foods sold per 100 g; for a dish the numbers depend on the recipe, and the water in cooked
   * food makes it look better per 100 g than it is. The rating is still given, marked as approximate.
   */
  approximate: boolean;
  /** Short reasons the user can read. */
  highlights: string[];
}

/** Whether a food is a packaged product: it has a barcode or a shelf from the product database. */
export const isPackaged = (food: Pick<RatedFood, 'barcode' | 'category'>) => !!food.barcode || !!food.category;

const KJ_PER_KCAL = 4.184;
const STARS: Record<NutriGrade, number> = { A: 5, B: 4, C: 3, D: 2, E: 1 };

/** Points = how many of the thresholds the value is above. */
const above = (value: number, thresholds: number[]) => thresholds.filter(t => value > t).length;
/** `count` thresholds, `step` apart, starting at `step`. */
const steps = (step: number, count: number) => Array.from({ length: count }, (_, i) => Math.round(step * (i + 1) * 1000) / 1000);

// ── 2023 thresholds, per 100 g or 100 ml ──
const ENERGY_KJ = steps(335, 10);
const SUGAR_G = [3.4, 6.8, 10, 14, 17, 20, 24, 27, 31, 34, 37, 41, 44, 48, 51];
const SATURATED_FAT_G = steps(1, 10);
const SALT_G = steps(0.2, 20);
const PROTEIN_G = [2.4, 4.8, 7.2, 9.6, 12, 14, 17];
const FIBER_G = [3.0, 4.1, 5.2, 6.3, 7.4];

const DRINK_ENERGY_KJ = [30, 90, 150, 210, 240, 270, 300, 330, 360, 390];
const DRINK_SUGAR_G = [0.5, 2, 3.5, 5, 6, 7, 8, 9, 10, 11];
const DRINK_PROTEIN_G = [1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3.0];

// Fats, oils, nuts and seeds.
const SATURATED_ENERGY_KJ = steps(120, 10);
/** Saturated fat as a share of all the fat, in %. Counted from each threshold up (>=), not above it. */
const SATURATED_RATIO_PCT = [10, 16, 22, 28, 34, 40, 46, 52, 58, 64];
/** kJ in a gram of saturated fat, as the label rules count it. */
const KJ_PER_FAT_G = 37;
const FATS_PROTEIN_IGNORED_FROM = 7;
/** The most protein points a red meat product can have. */
const RED_MEAT_PROTEIN_MAX = 2;

/** Protein stops counting for a general food with this many points against it or more. */
const PROTEIN_IGNORED_FROM = 11;

const fruitPoints = (pct: number, drink: boolean) => (pct > 80 ? (drink ? 6 : 5) : pct > 60 ? (drink ? 4 : 2) : pct > 40 ? (drink ? 2 : 1) : 0);

/** Which of the 2023 scales a food is scored on. */
type Kind = 'drink' | 'fats' | 'cheese' | 'redMeat' | 'general';

const FAT_NAMES = /\b(butter|ghee|margarine|lard|vanaspati|dalda)\b/i;
const NUT_NAMES =
  /\b(nuts?|almonds?|badam|cashews?|kaju|walnuts?|akhrot|pistachios?|pista|peanuts?|groundnuts?|hazelnuts?|pecans?|macadamias?|seeds?|flax ?seeds?|alsi|chia|til|sesame|tahini)\b/i;
const CHEESE_NAMES = /\b(cheese|paneer|chhena|chena|cheddar|mozzarella|parmesan|feta|gouda|brie|camembert|ricotta|halloumi|emmental)\b/i;
const RED_MEAT_NAMES = /\b(beef|mutton|lamb|pork|goat|veal|venison|bacon|ham|salami|pepperoni|keema|kheema)\b/i;
/** A product named after a red meat that is not one: chicken ham, soy keema. */
const NOT_RED_MEAT = /\b(chicken|turkey|fish|soy|soya|veg|vegan|plant|mushroom)\b/i;
/** Cream sold as a fat (fresh, whipping, cooking, sour cream, malai), which the rules count with fats. */
const CREAM_NAMES = /\b(cream|malai|cr[eè]me fra[iî]che)\b/i;
/** Named after cream but not cream: ice cream, cream biscuits, cream cheese, malai kofta, coffee cream (a drink). */
const NOT_CREAM =
  /\b(ice|kulfi|biscuits?|cookies?|wafers?|cakes?|pastr(y|ies)|rolls?|buns?|puffs?|cones?|cheese|soup|of|coffee|sandwich|crackers?|chocolates?|candy|toffee|kofta|paneer|chicken|tikka|kebab|curry|sabzi|chaap|methi|matar|filled)\b/i;
/** Coconut flesh, milk and cream, which the rules count with nuts and seeds; not coconut water or drinks. */
const COCONUT_NAMES = /\b(coconut|nariyal|copra|khopra|kopra)\b/i;
const NOT_COCONUT =
  /\b(water|drinks?|juice|chutney|curry|rice|barfi|burfi|ladd?oo|ladu|cookies?|biscuits?|candy|chikki|sweets?|cakes?|bars?|chocolates?|cookies?|macaroons?|sugar|jaggery)\b/i;
/** Oils pressed from a whole fruit, vegetable or legume, which count as fruit and vegetables. Not blends. */
const FRUIT_OILS = /\b(olive|avocado|soy|soya|soybean)\b/i;

/**
 * The kind of food: the one the product database gave it, or else told from its name and
 * numbers. Each name test also asks for numbers only that kind has, so a dish named after one
 * ("butter chicken", "cheese pizza", "peanut chikki") stays general.
 */
function kindOf(food: RatedFood): Kind {
  if (isNutriKind(food.nutriKind)) return food.nutriKind === 'water' ? 'drink' : food.nutriKind;
  if (food.isBeverage) return 'drink';
  const per100 = (value: number | null | undefined) => ((value ?? 0) * 100) / food.servingGrams!;
  const name = food.name ?? '';
  const fat = per100(food.fatG);
  const sugar = per100(food.sugarG);
  const protein = per100(food.proteinG);
  const carbs = food.carbsG == null ? null : per100(food.carbsG);
  // An oil is all fat; butter and ghee are most of it; nuts, seeds and their butters are mostly fat and not sweet.
  if (fat >= 80 || (fat >= 60 && FAT_NAMES.test(name)) || (fat >= 30 && sugar <= 15 && NUT_NAMES.test(name))) return 'fats';
  // Cream has at least 18 % fat and little protein; coconut flesh and milk are fatty and not sweet.
  if (fat >= 18 && protein < 5 && sugar <= 15 && CREAM_NAMES.test(name) && !NOT_CREAM.test(name)) return 'fats';
  if (fat >= 5 && sugar <= 15 && COCONUT_NAMES.test(name) && !NOT_COCONUT.test(name)) return 'fats';
  if (CHEESE_NAMES.test(name) && per100(food.proteinG) >= 8 && (carbs === null || carbs <= 10)) return 'cheese';
  if (RED_MEAT_NAMES.test(name) && !NOT_RED_MEAT.test(name)) return 'redMeat';
  return 'general';
}

function gradeOf(score: number, kind: Kind): NutriGrade {
  if (kind === 'drink') return score <= 2 ? 'B' : score <= 6 ? 'C' : score <= 9 ? 'D' : 'E'; // only water is A
  if (kind === 'fats') return score <= -6 ? 'A' : score <= 2 ? 'B' : score <= 10 ? 'C' : score <= 18 ? 'D' : 'E';
  return score <= 0 ? 'A' : score <= 2 ? 'B' : score <= 10 ? 'C' : score <= 18 ? 'D' : 'E';
}

// Each grade's slice of the 0-to-5 scale: [fewest points, most points, score at fewest, score at most].
type Band = [best: number, worst: number, top: number, bottom: number];
const FOOD_BANDS: Record<NutriGrade, Band> = {
  A: [-5, 0, 5, 4.5],
  B: [1, 2, 4.3, 3.6],
  C: [3, 10, 3.4, 2.5],
  D: [11, 18, 2.4, 1.5],
  E: [19, 35, 1.4, 0.3],
};
const FATS_BANDS: Record<NutriGrade, Band> = {
  ...FOOD_BANDS,
  A: [-17, -6, 5, 4.5],
  B: [-5, 2, 4.3, 3.6],
};
const DRINK_BANDS: Record<NutriGrade, Band> = {
  A: [0, 0, 5, 5], // only water
  B: [-4, 2, 4.4, 3.5],
  C: [3, 6, 3.4, 2.5],
  D: [7, 9, 2.4, 1.5],
  E: [10, 20, 1.4, 0.3],
};

/** Where a food sits in its grade's slice; the middle of it when the points are unknown. */
function scoreOutOf5(grade: NutriGrade, points: number | null, kind: Kind): number {
  const [best, worst, top, bottom] = (kind === 'drink' ? DRINK_BANDS : kind === 'fats' ? FATS_BANDS : FOOD_BANDS)[grade];
  const share = points === null ? 0.5 : worst === best ? 0 : Math.min(1, Math.max(0, (points - best) / (worst - best)));
  return Math.round((top - share * (top - bottom)) * 10) / 10;
}

// Non-nutritive sweeteners, as the 2023 rules list them: the EU's authorised sweeteners less
// the polyols (sorbitol, xylitol, erythritol, ...) and alitame.
const SWEETENER_CODES = '950|951|952|954|955|957|959|960[a-d]?|961|962|969';
const SWEETENER_E = new RegExp(`^E(${SWEETENER_CODES})$`, 'i');
const SWEETENER_WORDS = new RegExp(
  `\\b(acesulfame|aspartame|cyclamates?|saccharins?|sucralose|thaumatin|neohesperidine?|steviol|stevia|rebaudioside|neotame|advantame|(?:ins|e)\\s?-?(?:${SWEETENER_CODES}))\\b`,
  'i',
);

/** Whether a food has non-nutritive sweeteners; null when neither its E-numbers nor its ingredients are on record. */
export function hasSweeteners(food: Pick<RatedFood, 'additives' | 'ingredients'>): boolean | null {
  if (food.additives?.some(code => SWEETENER_E.test(code.replace(/\s/g, '')))) return true;
  if (food.ingredients && SWEETENER_WORDS.test(food.ingredients)) return true;
  return food.additives != null || !!food.ingredients ? false : null;
}

/** The Nutri-Score points and grade, or null when a nutrient it depends on is unknown. */
export function nutriScore(food: RatedFood): { score: number; grade: NutriGrade; best: NutriGrade; worst: NutriGrade; kind: Kind } | null {
  if (!food.servingGrams || food.servingGrams <= 0) return null;
  if (food.saturatedFatG == null || food.sugarG == null || food.sodiumMg == null) return null;
  const per100 = (value: number | null | undefined) => ((value ?? 0) * 100) / food.servingGrams!;

  const kind = kindOf(food);
  const drink = kind === 'drink';
  const fats = kind === 'fats';
  const energyKj = per100(food.caloriesKcal) * KJ_PER_KCAL;
  const sugar = per100(food.sugarG);
  const saltG = (per100(food.sodiumMg) * 2.5) / 1000;
  const protein = per100(food.proteinG);
  // An olive, avocado or soybean oil is all fruit and vegetables, as far as the rules go.
  const name = food.name ?? '';
  const fruitPct = food.fruitVegPct ?? (fats && FRUIT_OILS.test(name) && /\boil\b/i.test(name) && !/\bblend/i.test(name) ? 100 : null);
  const fruit = fruitPoints(fruitPct ?? 0, drink);
  const fiber = above(per100(food.fiberG), FIBER_G);
  const sweetened = drink ? hasSweeteners(food) : false;

  const saturated = per100(food.saturatedFatG);
  const fat = per100(food.fatG);
  const saturatedRatio = fat > 0 ? (saturated / fat) * 100 : 0;
  const against =
    (fats ? above(saturated * KJ_PER_FAT_G, SATURATED_ENERGY_KJ) : above(energyKj, drink ? DRINK_ENERGY_KJ : ENERGY_KJ)) +
    above(sugar, drink ? DRINK_SUGAR_G : SUGAR_G) +
    (fats ? SATURATED_RATIO_PCT.filter(t => saturatedRatio >= t).length : above(saturated, SATURATED_FAT_G)) +
    above(saltG, SALT_G) +
    (sweetened ? 4 : 0);
  const fullProteinPoints = above(protein, drink ? DRINK_PROTEIN_G : PROTEIN_G);
  const proteinPoints = kind === 'redMeat' ? Math.min(RED_MEAT_PROTEIN_MAX, fullProteinPoints) : fullProteinPoints;
  const ignoredFrom = fats ? FATS_PROTEIN_IGNORED_FROM : PROTEIN_IGNORED_FROM;
  const countsProtein = drink || kind === 'cheese' || against < ignoredFrom;

  const score = against - fiber - fruit - (countsProtein ? proteinPoints : 0);
  // Among drinks only water is an A: nothing in it at all. The product database says so for a pack.
  const water =
    food.nutriKind === 'water' ||
    (!isNutriKind(food.nutriKind) && drink && energyKj <= 8 && sugar <= 0.1 && /\bwater\b/i.test(name) && !/\b(coconut|flavou?red|tonic|sugar|rose)\b/i.test(name));
  // What the grade could be at most and at least, given what the numbers here do not say: the
  // share of fruit and vegetables, fibre when it is not on the label, whether protein counts
  // (it always does for a cheese not recognised as one), and sweeteners in a drink whose
  // ingredients are not on record (4 points against).
  const bestScore = against - (food.fiberG == null ? FIBER_G.length : fiber) - (fruitPct == null ? fruitPoints(100, drink) : fruit) - proteinPoints;
  const worstProtein = countsProtein ? proteinPoints : 0;
  const worstScore = against - fiber - fruit - worstProtein + (sweetened === null ? 4 : 0);
  return { score, kind, grade: water ? 'A' : gradeOf(score, kind), best: water ? 'A' : gradeOf(bestScore, kind), worst: water ? 'A' : gradeOf(worstScore, kind) };
}

/**
 * Why a food's numbers cannot be right, or null when they hold together. A food that fails
 * is not rated: a rating worked out from wrong numbers is worse than none.
 */
export function dataProblem(food: RatedFood): string | null {
  if (!food.servingGrams || food.servingGrams <= 0) return null;
  const per100 = (value: number | null | undefined) => ((value ?? 0) * 100) / food.servingGrams!;
  const kcal = per100(food.caloriesKcal);
  const protein = per100(food.proteinG);
  const fat = per100(food.fatG);
  const carbs = food.carbsG == null ? null : per100(food.carbsG);
  if (kcal > 905) return 'More calories than pure fat has';
  if (protein > 100 || fat > 100 || (carbs ?? 0) > 100 || protein + fat + (carbs ?? 0) > 105) return 'Protein, carbs and fat add up to more than the food weighs';
  if (food.saturatedFatG != null && per100(food.saturatedFatG) > fat + 1) return 'More saturated fat than fat';
  if (carbs !== null && food.sugarG != null && per100(food.sugarG) > carbs + 1) return 'More sugar than carbohydrate';
  if (food.sodiumMg != null && per100(food.sodiumMg) > 40_000) return 'More sodium than pure salt has';
  if (carbs !== null) {
    const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
    // Fibre, polyols and alcohol move the sum a little; this is for numbers far apart.
    if (Math.abs(kcal - fromMacros) > Math.max(80, 0.4 * Math.max(kcal, fromMacros))) return 'Calories do not match the protein, carbs and fat';
    if (kcal === 0 && fromMacros === 0 && !food.isBeverage) return 'No nutrition values';
  }
  return null;
}

function highlights(food: RatedFood): string[] {
  if (!food.servingGrams || food.servingGrams <= 0) return [];
  const per100 = (value: number | null | undefined) => ((value ?? 0) * 100) / food.servingGrams!;
  const sugar = per100(food.sugarG);
  const sodium = per100(food.sodiumMg);
  const saturated = per100(food.saturatedFatG);
  const out: string[] = [];
  // The "high" levels used on UK traffic-light labels; drinks are judged at half of them.
  const scale = food.isBeverage ? 0.5 : 1;
  if (sugar >= 22.5 * scale) out.push('High in sugar');
  if (sodium >= 600 * scale) out.push('High in salt');
  if (saturated >= 5 * scale) out.push('High in saturated fat');
  if (!food.isBeverage && per100(food.caloriesKcal) >= 400) out.push('Very calorie-dense');
  if (per100(food.proteinG) >= 12) out.push('High in protein');
  if (per100(food.fiberG) >= 6) out.push('High in fibre');
  return out;
}

const isGrade = (letter: string): letter is NutriGrade => letter in STARS;

/** Null when there is neither a grade from the product database nor enough data to work one out. */
export function healthRating(food: RatedFood): HealthRating | null {
  if (dataProblem(food)) return null;
  const official = food.nutriGrade?.trim().toUpperCase();
  const calculated = nutriScore(food);
  // The product database's grade knows things these numbers do not (how much of the food is
  // fruit, what kind of food it is), so it is kept while it is one the numbers allow. But it
  // is often worked out from an incomplete entry (water graded E, a sugary bar graded A): a
  // grade the numbers rule out gives way to our own sum. Oils, nuts, seeds and their butters
  // keep it always: whether an oil's olive, rapeseed or walnut counts as fruit and vegetables is not in these numbers.
  const possible = !calculated || calculated.kind === 'fats' || (!!official && official >= calculated.best && official <= calculated.worst);
  const fromDatabase = !!official && isGrade(official) && possible;
  const grade = fromDatabase ? (official as NutriGrade) : calculated?.grade;
  if (!grade) return null;
  return {
    score: scoreOutOf5(grade, calculated?.score ?? null, calculated?.kind ?? (food.isBeverage ? 'drink' : 'general')),
    stars: STARS[grade],
    grade,
    source: fromDatabase ? 'official' : 'calculated',
    approximate: !isPackaged(food),
    highlights: highlights(food),
  };
}

/**
 * The score kept with a food in the database (foods.rating_score), so foods can be ranked
 * and filtered there. Null for a food that cannot be rated, or has no known weight.
 */
export function ratingScoreOf(food: Omit<RatedFood, 'proteinG' | 'fatG'> & { proteinG?: number; fatG?: number }): number | null {
  if (!food.servingGrams || food.servingGrams <= 0) return null;
  // Protein and fat may be left out when a food is saved; the database stores them as 0.
  return healthRating({ ...food, proteinG: food.proteinG ?? 0, fatG: food.fatG ?? 0 })?.score ?? null;
}
