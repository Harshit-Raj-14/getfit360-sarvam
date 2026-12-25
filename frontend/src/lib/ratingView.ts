import type { Ionicons } from '@expo/vector-icons';
import type { Food, Nutrients, NutriGrade, ProductCategory } from '@/api/types';
import type { ColorName } from '@/theme';
import { ACTIVITIES } from './exercise';
import { fmt } from './units';

// How a health rating is put on screen: the words and colours for a grade, the shelves,
// and the nutrient-by-nutrient reading of a food behind its score. The score itself comes
// from the server (lib/rating.ts mirrors it for demo mode).

type Icon = keyof typeof Ionicons.glyphMap;

export const GRADE_COLOR: Record<NutriGrade, ColorName> = { A: 'gradeA', B: 'gradeB', C: 'gradeC', D: 'gradeD', E: 'gradeE' };
export const GRADE_SOFT: Record<NutriGrade, ColorName> = {
  A: 'gradeASoft',
  B: 'gradeBSoft',
  C: 'gradeCSoft',
  D: 'gradeDSoft',
  E: 'gradeESoft',
};

/** A reading from best (0) to worst (4), and its colours. */
export type Tone = 0 | 1 | 2 | 3 | 4;
export const TONE_COLOR: ColorName[] = ['gradeA', 'gradeB', 'gradeC', 'gradeD', 'gradeE'];
export const TONE_SOFT: ColorName[] = ['gradeASoft', 'gradeBSoft', 'gradeCSoft', 'gradeDSoft', 'gradeESoft'];

/** What a grade means. The words describe the rating, not the product. */
export const VERDICTS: Record<NutriGrade, { word: string; emoji: string; line: string }> = {
  A: { word: 'Excellent', emoji: '🤩', line: 'Eat it, enjoy it, repeat.' },
  B: { word: 'Good', emoji: '😊', line: 'A solid everyday pick.' },
  C: { word: 'Okay', emoji: '😐', line: 'Fine now and then.' },
  D: { word: 'Poor', emoji: '😬', line: 'Better as a sometimes food.' },
  E: { word: 'Very poor', emoji: '🙈', line: 'A rare treat, at most.' },
};

export const CATEGORIES: Record<ProductCategory, { label: string; emoji: string; tint: ColorName }> = {
  biscuits: { label: 'Biscuits', emoji: '🍪', tint: 'gradeCSoft' },
  bakery: { label: 'Bread & cakes', emoji: '🍞', tint: 'gradeDSoft' },
  sweets: { label: 'Chocolates & sweets', emoji: '🍫', tint: 'gradeESoft' },
  breakfast: { label: 'Breakfast & spreads', emoji: '🥣', tint: 'gradeBSoft' },
  instant: { label: 'Instant & ready meals', emoji: '🍜', tint: 'gradeDSoft' },
  dairy: { label: 'Dairy & eggs', emoji: '🥛', tint: 'gradeASoft' },
  drinks: { label: 'Drinks & juices', emoji: '🧃', tint: 'gradeCSoft' },
  sauces: { label: 'Sauces & pickles', emoji: '🥫', tint: 'gradeESoft' },
  snacks: { label: 'Chips & namkeen', emoji: '🍿', tint: 'gradeBSoft' },
  staples: { label: 'Staples & nuts', emoji: '🌾', tint: 'gradeASoft' },
};

// ───────────── daily amounts ─────────────

export interface DailyTargets extends Nutrients {
  /** False when these are typical adult amounts, not the user's own goal. */
  personal: boolean;
}

/** Typical adult amounts, used until the user has a goal. */
const TYPICAL_DAY: Nutrients = { caloriesKcal: 2000, proteinG: 60, carbsG: 275, fatG: 67, sugarG: 50, fiberG: 30, sodiumMg: 2000 };

export function dailyTargets(goal: Nutrients | null | undefined): DailyTargets {
  if (!goal) return { ...TYPICAL_DAY, personal: false };
  return {
    caloriesKcal: goal.caloriesKcal,
    proteinG: goal.proteinG,
    carbsG: goal.carbsG,
    fatG: goal.fatG,
    sugarG: goal.sugarG ?? TYPICAL_DAY.sugarG,
    fiberG: goal.fiberG ?? TYPICAL_DAY.fiberG,
    sodiumMg: goal.sodiumMg ?? TYPICAL_DAY.sodiumMg,
    personal: true,
  };
}

// ───────────── nutrient by nutrient ─────────────

export type Basis = 'per100' | 'serving';

export interface Insight {
  key: string;
  label: string;
  icon: Icon;
  tone: Tone;
  /** Shown on the right of the row, e.g. "43 g" or "Ultra-processed". */
  value: string;
  /** One line shown when the row is opened. */
  note?: string;
  /** Where the amount in 100 g falls on a five-step scale. */
  meter?: { position: number; marker: string; labels: string[]; colors: ColorName[]; caption?: string };
  /** Shown as chips when the row is opened, e.g. the additives. */
  chips?: string[];
}

interface Rule {
  key: 'caloriesKcal' | 'sugarG' | 'fatG' | 'saturatedFatG' | 'sodiumMg' | 'proteinG' | 'fiberG';
  label: string;
  icon: Icon;
  unit: string;
  /** Per 100 g: the four steps between the five levels. The second is "low", the last "high". */
  edges: [number, number, number, number];
  /** Drinks are judged per 100 ml, on a stricter scale. */
  drinkEdges?: [number, number, number, number];
  /** Protein and fibre: more is better. */
  goodWhenHigh?: boolean;
  dailyAmount: (t: DailyTargets) => number | null | undefined;
}

// "Low" and "high" follow the UK front-of-pack traffic-light levels; the steps in between
// split each range so a food can be placed on a five-colour scale.
const RULES: Rule[] = [
  { key: 'caloriesKcal', label: 'Energy', icon: 'flame-outline', unit: 'kcal', edges: [120, 240, 400, 600], drinkEdges: [10, 25, 45, 70], dailyAmount: t => t.caloriesKcal },
  { key: 'sugarG', label: 'Sugar', icon: 'cube-outline', unit: 'g', edges: [2, 5, 12, 22.5], drinkEdges: [1, 2.5, 6, 11.25], dailyAmount: t => t.sugarG },
  { key: 'fatG', label: 'Fat', icon: 'water-outline', unit: 'g', edges: [1.5, 3, 10, 17.5], drinkEdges: [0.75, 1.5, 5, 8.75], dailyAmount: t => t.fatG },
  // No more than a tenth of the day's energy from saturated fat (WHO), at 9 kcal a gram.
  { key: 'saturatedFatG', label: 'Saturated fat', icon: 'water', unit: 'g', edges: [0.75, 1.5, 3, 5], drinkEdges: [0.4, 0.75, 1.5, 2.5], dailyAmount: t => (t.caloriesKcal * 0.1) / 9 },
  { key: 'sodiumMg', label: 'Sodium (salt)', icon: 'flask-outline', unit: 'mg', edges: [60, 120, 360, 600], drinkEdges: [30, 60, 180, 300], dailyAmount: t => t.sodiumMg },
  { key: 'proteinG', label: 'Protein', icon: 'barbell-outline', unit: 'g', edges: [3, 6, 12, 20], goodWhenHigh: true, dailyAmount: t => t.proteinG },
  { key: 'fiberG', label: 'Fibre', icon: 'leaf-outline', unit: 'g', edges: [1.5, 3, 6, 10], goodWhenHigh: true, dailyAmount: t => t.fiberG },
];

const BAD_COLORS: ColorName[] = TONE_COLOR;
const GOOD_COLORS: ColorName[] = ['track', 'track', 'gradeB', 'gradeA', 'gradeA'];

const amount = (value: number, unit: string) => `${fmt(value, value < 10 ? 1 : 0)} ${unit}`;

// NOVA groups, by how much the food has been changed from its original form.
/** How processed a food is (NOVA group 1 to 4). Shown beside the score, never mixed into it. */
export const PROCESSING: Record<number, { tone: Tone; value: string; note: string }> = {
  1: { tone: 0, value: 'Unprocessed', note: 'Whole or barely changed: washed, cut, dried, frozen or pasteurised.' },
  2: { tone: 1, value: 'Cooking ingredient', note: 'Pressed, milled or refined from whole foods, like oil, butter or flour.' },
  3: { tone: 2, value: 'Processed', note: 'Whole foods with salt, sugar or oil added, like cheese, pickles or fresh bread.' },
  4: { tone: 4, value: 'Ultra-processed', note: 'A factory recipe with ingredients you would not find in a kitchen. Best kept for now and then.' },
};

export interface FoodReading {
  /** Orange and red: what to think twice about. */
  concern: Insight[];
  /** Amber: fine in moderation. */
  moderate: Insight[];
  /** Green: what is good about it. */
  good: Insight[];
  /** Every nutrient on record, for the chosen basis. */
  table: { label: string; value: string; indent?: boolean }[];
}

/**
 * Reads a food nutrient by nutrient. The colour of each nutrient always comes from what is
 * in 100 g (so foods compare fairly); the amounts and the share of the day follow `basis`.
 * Without a known weight nothing can be judged and the lists are empty.
 */
export function readFood(food: Food, basis: Basis, targets: DailyTargets): FoodReading {
  const grams = food.servingGrams;
  const shown = (value: number) => (basis === 'per100' && grams ? (value * 100) / grams : value);
  const insights: Insight[] = [];

  if (food.novaGroup && PROCESSING[food.novaGroup]) {
    insights.push({ key: 'processing', label: 'Processing', icon: 'construct-outline', ...PROCESSING[food.novaGroup] });
  }
  if (food.additives) {
    const n = food.additives.length;
    insights.push({
      key: 'additives',
      label: 'Additives',
      icon: 'color-filter-outline',
      tone: n === 0 ? 0 : n < 5 ? 2 : 3,
      value: n === 0 ? 'None' : String(n),
      note: n === 0 ? 'No additives in the ingredients on record.' : 'From the ingredients on the pack. More additives usually means more processing.',
      chips: food.additives.map(additiveLabel),
    });
  }

  if (grams) {
    for (const rule of RULES) {
      const perServing = food[rule.key];
      if (perServing == null) continue;
      const per100 = (perServing * 100) / grams;
      const edges = (food.isBeverage && rule.drinkEdges) || rule.edges;
      const level = edges.filter(edge => per100 > edge).length;
      // Protein and fibre are listed only when the food is high in them; too little is not a worry.
      if (rule.goodWhenHigh && level < 3) continue;
      const tone = (rule.goodWhenHigh ? 0 : level) as Tone;

      const bounds = [0, ...edges, edges[3] * 2];
      const within = Math.min(1, (per100 - bounds[level]) / (bounds[level + 1] - bounds[level]));
      const daily = rule.dailyAmount(targets);
      const share = daily ? Math.round((shown(perServing) / daily) * 100) : null;
      const of = rule.goodWhenHigh ? 'target' : rule.key === 'caloriesKcal' ? 'calories' : 'limit';

      insights.push({
        key: rule.key,
        label: rule.label,
        icon: rule.icon,
        tone,
        value: amount(shown(perServing), rule.unit),
        note: share === null ? undefined : `${share}% of ${targets.personal ? 'your' : 'a typical'} daily ${of}`,
        meter: {
          position: (level + Math.max(0, within)) / 5,
          marker: fmt(per100, per100 < 10 ? 1 : 0),
          labels: ['0', ...edges.map(edge => fmt(edge, 2))],
          colors: rule.goodWhenHigh ? GOOD_COLORS : BAD_COLORS,
          caption: basis === 'serving' ? `The scale shows what is in 100 ${food.isBeverage ? 'ml' : 'g'}` : undefined,
        },
      });
    }
  }

  const row = (label: string, value: number | null | undefined, unit: string, indent?: boolean) =>
    value == null ? [] : [{ label, value: amount(shown(value), unit), indent }];

  return {
    concern: insights.filter(i => i.tone >= 3).sort((a, b) => b.tone - a.tone),
    moderate: insights.filter(i => i.tone === 2),
    good: insights.filter(i => i.tone <= 1),
    table: [
      ...row('Energy', food.caloriesKcal, 'kcal'),
      ...row('Protein', food.proteinG, 'g'),
      ...row('Carbs', food.carbsG, 'g'),
      ...row('of which sugar', food.sugarG, 'g', true),
      ...row('Fat', food.fatG, 'g'),
      ...row('of which saturated', food.saturatedFatG, 'g', true),
      ...row('Fibre', food.fiberG, 'g'),
      ...row('Sodium', food.sodiumMg, 'mg'),
    ],
  };
}

// ───────────── one serving, in everyday terms ─────────────

const GRAMS_PER_TEASPOON_OF_SUGAR = 4;
const PROTEIN_IN_AN_EGG_G = 6.3;
const WALKING_MET = ACTIVITIES.find(a => a.key === 'walking')!.met[1];

/** Up to three plain comparisons for one serving of a food. */
export function servingFacts(food: Food, weightKg: number, targets: DailyTargets): { emoji: string; text: string }[] {
  const facts: { emoji: string; text: string }[] = [];
  const teaspoons = (food.sugarG ?? 0) / GRAMS_PER_TEASPOON_OF_SUGAR;
  if (teaspoons >= 1) {
    const n = Math.round(teaspoons * 2) / 2;
    facts.push({ emoji: '🥄', text: `About ${n} ${n === 1 ? 'teaspoon' : 'teaspoons'} of sugar` });
  }
  const walkMinutes = Math.round(food.caloriesKcal / ((WALKING_MET * weightKg) / 60));
  if (food.caloriesKcal >= 50) facts.push({ emoji: '🚶', text: `About ${walkMinutes} min of walking to burn it off` });
  const saltShare = targets.sodiumMg ? Math.round(((food.sodiumMg ?? 0) / targets.sodiumMg) * 100) : 0;
  if (saltShare >= 15) facts.push({ emoji: '🧂', text: `${saltShare}% of ${targets.personal ? 'your' : 'a'} day's salt` });
  if (food.proteinG >= 10) {
    const eggs = Math.round((food.proteinG / PROTEIN_IN_AN_EGG_G) * 2) / 2;
    facts.push({ emoji: '💪', text: `As much protein as ${eggs} ${eggs === 1 ? 'egg' : 'eggs'}` });
  }
  return facts.slice(0, 3);
}

// ───────────── additives ─────────────

// The additives most often seen on packs. Others are shown by their E-number alone.
const ADDITIVE_NAMES: Record<string, string> = {
  e100: 'Curcumin',
  e101: 'Riboflavin',
  e102: 'Tartrazine',
  e110: 'Sunset yellow',
  e120: 'Carmine',
  e122: 'Carmoisine',
  e124: 'Ponceau 4R',
  e129: 'Allura red',
  e133: 'Brilliant blue',
  e150a: 'Caramel colour',
  e150c: 'Caramel colour',
  e150d: 'Caramel colour',
  e160a: 'Carotenes',
  e160b: 'Annatto',
  e160c: 'Paprika extract',
  e171: 'Titanium dioxide',
  e200: 'Sorbic acid',
  e202: 'Potassium sorbate',
  e211: 'Sodium benzoate',
  e220: 'Sulphur dioxide',
  e223: 'Sodium metabisulphite',
  e224: 'Potassium metabisulphite',
  e250: 'Sodium nitrite',
  e260: 'Acetic acid',
  e270: 'Lactic acid',
  e296: 'Malic acid',
  e300: 'Vitamin C',
  e306: 'Vitamin E',
  e319: 'TBHQ',
  e320: 'BHA',
  e321: 'BHT',
  e322: 'Lecithin',
  e330: 'Citric acid',
  e331: 'Sodium citrate',
  e338: 'Phosphoric acid',
  e339: 'Sodium phosphates',
  e340: 'Potassium phosphates',
  e341: 'Calcium phosphates',
  e401: 'Sodium alginate',
  e407: 'Carrageenan',
  e410: 'Locust bean gum',
  e412: 'Guar gum',
  e414: 'Gum arabic',
  e415: 'Xanthan gum',
  e420: 'Sorbitol',
  e422: 'Glycerol',
  e440: 'Pectin',
  e450: 'Diphosphates',
  e451: 'Triphosphates',
  e452: 'Polyphosphates',
  e460: 'Cellulose',
  e466: 'Cellulose gum',
  e471: 'Mono- and diglycerides',
  e472e: 'DATEM',
  e476: 'PGPR',
  e481: 'Sodium stearoyl lactylate',
  e500: 'Sodium carbonates',
  e501: 'Potassium carbonates',
  e503: 'Ammonium carbonates',
  e508: 'Potassium chloride',
  e509: 'Calcium chloride',
  e551: 'Silicon dioxide',
  e621: 'MSG',
  e627: 'Disodium guanylate',
  e631: 'Disodium inosinate',
  e635: 'Disodium ribonucleotides',
  e950: 'Acesulfame K',
  e951: 'Aspartame',
  e954: 'Saccharin',
  e955: 'Sucralose',
  e960: 'Steviol glycosides',
  e965: 'Maltitol',
  e1422: 'Modified starch',
  e1442: 'Modified starch',
};

/** "E150d · Caramel colour", or the E-number alone when the name is not in the list. */
export function additiveLabel(code: string): string {
  const key = code.toLowerCase();
  // E322i is a form of E322.
  const name = ADDITIVE_NAMES[key] ?? ADDITIVE_NAMES[key.replace(/[a-z]+$/, '')];
  return name ? `${code} · ${name}` : code;
}
